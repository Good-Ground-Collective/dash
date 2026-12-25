import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { InMemoryDeviceTokenRepository } from '#src/auth/__tests__/support/in-memory-device-token-repository.ts';
import { StoredDeviceRegistry } from '#src/auth/services/device-registry/device-registry.ts';
import {
  adaId,
  graceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';

let tokens: InMemoryDeviceTokenRepository;
let clock: Date;
let registry: StoredDeviceRegistry;

beforeEach(() => {
  tokens = new InMemoryDeviceTokenRepository();
  clock = new Date('2026-03-01T12:00:00Z');
  registry = new StoredDeviceRegistry({ tokens, now: () => clock });
});

describe('StoredDeviceRegistry.issue', () => {
  it('returns a dash_device_ token of 40 alphanumerics once and stores only its hash', async () => {
    const issued = await registry.issue({
      personId: adaId,
      workspaceId: null,
      name: 'Ada’s phone',
      platform: 'ios',
    });

    expect(issued.token).toMatch(/^dash_device_[A-Za-z0-9]{40}$/);
    expect(issued.tokenStart).toBe(issued.token.slice(0, 18));
    expect(JSON.stringify(tokens.rows)).not.toContain(issued.token);
    expect(tokens.rows[0]?.tokenHash).not.toBe(issued.token);
  });
});

describe('StoredDeviceRegistry.verify', () => {
  it('round-trips an issued token', async () => {
    const issued = await registry.issue({
      personId: adaId,
      workspaceId: foundingWorkspaceId,
      name: 'phone',
      platform: 'ios',
    });

    await expect(registry.verify({ token: issued.token })).resolves.toEqual({
      deviceId: issued.id,
      personId: adaId,
      workspaceId: foundingWorkspaceId,
    });
  });

  it('answers null for an unknown or wrongly prefixed token', async () => {
    await registry.issue({
      personId: adaId,
      workspaceId: null,
      name: 'phone',
      platform: 'ios',
    });

    await expect(
      registry.verify({ token: `dash_device_${'x'.repeat(40)}` }),
    ).resolves.toBeNull();
    await expect(
      registry.verify({ token: `dash_live_${'x'.repeat(40)}` }),
    ).resolves.toBeNull();
    await expect(registry.verify({ token: '' })).resolves.toBeNull();
  });

  it('records use at most once a minute', async () => {
    const issued = await registry.issue({
      personId: adaId,
      workspaceId: null,
      name: 'phone',
      platform: 'ios',
    });
    const first = clock;

    await registry.verify({ token: issued.token });
    clock = new Date(first.getTime() + 30_000);
    await registry.verify({ token: issued.token });
    expect(tokens.rows[0]?.lastUsedAt).toEqual(first);

    clock = new Date(first.getTime() + 61_000);
    await registry.verify({ token: issued.token });
    expect(tokens.rows[0]?.lastUsedAt).toEqual(clock);
  });
});

describe('StoredDeviceRegistry.listFor and revoke', () => {
  it('lists a person’s devices without any hash', async () => {
    await registry.issue({
      personId: adaId,
      workspaceId: null,
      name: 'one',
      platform: 'ios',
    });
    await registry.issue({
      personId: graceId,
      workspaceId: null,
      name: 'two',
      platform: 'ios',
    });

    const listed = await registry.listFor({ personId: adaId });

    expect(listed.map(({ name }) => name)).toEqual(['one']);
    expect(Object.keys(listed[0] ?? {}).sort()).toEqual([
      'createdAt',
      'id',
      'lastUsedAt',
      'name',
      'platform',
      'tokenStart',
    ]);
  });

  it('revokes only the owner’s device, and the token stops verifying', async () => {
    const issued = await registry.issue({
      personId: adaId,
      workspaceId: null,
      name: 'phone',
      platform: 'ios',
    });

    await expect(
      registry.revoke({ personId: graceId, deviceId: issued.id }),
    ).resolves.toBe(false);
    await expect(
      registry.revoke({ personId: adaId, deviceId: issued.id }),
    ).resolves.toBe(true);
    await expect(registry.verify({ token: issued.token })).resolves.toBeNull();
  });

  it('answers false for a device id that is not a uuid without asking the repository', async () => {
    await registry.issue({
      personId: adaId,
      workspaceId: null,
      name: 'phone',
      platform: 'ios',
    });
    const deleteOwn = vi.spyOn(tokens, 'deleteOwn');

    await expect(
      registry.revoke({ personId: adaId, deviceId: 'not-a-uuid' }),
    ).resolves.toBe(false);
    expect(deleteOwn).not.toHaveBeenCalled();
    expect(tokens.rows).toHaveLength(1);
  });
});

describe('StoredDeviceRegistry.signOut', () => {
  it('deletes the device the token belongs to without writing last_used_at', async () => {
    const issued = await registry.issue({
      personId: adaId,
      workspaceId: null,
      name: 'phone',
      platform: 'ios',
    });
    await registry.issue({
      personId: adaId,
      workspaceId: null,
      name: 'other',
      platform: 'ios',
    });
    const touch = vi.spyOn(tokens, 'touch');

    await expect(registry.signOut({ token: issued.token })).resolves.toBe(true);

    expect(tokens.rows.map(({ name }) => name)).toEqual(['other']);
    expect(touch).not.toHaveBeenCalled();
    await expect(registry.verify({ token: issued.token })).resolves.toBeNull();
  });

  it('leaves last_used_at alone and answers false for an unknown or wrongly prefixed token', async () => {
    await registry.issue({
      personId: adaId,
      workspaceId: null,
      name: 'phone',
      platform: 'ios',
    });
    const touch = vi.spyOn(tokens, 'touch');

    await expect(
      registry.signOut({ token: `dash_device_${'x'.repeat(40)}` }),
    ).resolves.toBe(false);
    await expect(
      registry.signOut({ token: `dash_live_${'x'.repeat(40)}` }),
    ).resolves.toBe(false);

    expect(touch).not.toHaveBeenCalled();
    expect(tokens.rows).toHaveLength(1);
  });
});

describe('StoredDeviceRegistry.switchWorkspace', () => {
  it('moves only the named device to the workspace', async () => {
    const [first, second] = await Promise.all(
      ['one', 'two'].map((name) =>
        registry.issue({
          personId: adaId,
          workspaceId: null,
          name,
          platform: 'ios',
        }),
      ),
    );

    await expect(
      registry.switchWorkspace({
        deviceId: first?.id ?? '',
        workspaceId: foundingWorkspaceId,
      }),
    ).resolves.toBe(true);

    await expect(
      registry.verify({ token: first?.token ?? '' }),
    ).resolves.toMatchObject({ workspaceId: foundingWorkspaceId });
    await expect(
      registry.verify({ token: second?.token ?? '' }),
    ).resolves.toMatchObject({ workspaceId: null });
  });
});
