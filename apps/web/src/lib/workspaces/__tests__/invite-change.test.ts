import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type { CreatedInvite } from '#lib/api/workspaces/workspace-invite-contracts.ts';
import type { WorkspaceInvites } from '#lib/api/workspaces/workspace-invites.ts';
import { SettingsInviteChange } from '#lib/workspaces/invite-change.ts';

class FakeInvites implements Pick<WorkspaceInvites, 'create' | 'revoke'> {
  fails: Error | null = null;

  async create(): Promise<CreatedInvite> {
    if (this.fails !== null) throw this.fails;
    return {
      id: 'i1',
      role: 'member',
      expiresAt: '2027-01-01T00:00:00.000Z',
      token: 'made-up',
    };
  }

  async revoke(): Promise<void> {
    if (this.fails !== null) throw this.fails;
  }
}

class Harness {
  readonly invites = new FakeInvites();
  readonly changes = new SettingsInviteChange({ invites: this.invites });

  static refusal(status: number, code: string): MissionControlError {
    return new MissionControlError({
      path: 'api/workspaces/invites',
      status,
      code,
    });
  }
}

describe('SettingsInviteChange', () => {
  it('hands back the new link’s token', async () => {
    await expect(
      new Harness().changes.create({ role: 'member' }),
    ).resolves.toEqual({ kind: 'created', token: 'made-up' });
  });

  it('reports a revoked invite', async () => {
    await expect(new Harness().changes.revoke({ id: 'i1' })).resolves.toEqual({
      kind: 'revoked',
    });
  });

  it.each([
    [403, 'WORKSPACE_PERMISSION_DENIED', null],
    [409, 'NO_ACTIVE_WORKSPACE', null],
    [401, 'WORKSPACE_SIGN_IN_REQUIRED', null],
    [404, 'INVITE_NOT_FOUND', null],
    [409, 'INVITE_USED', 'That invite was already used'],
  ])('loads the page again after %i %s', async (status, code, message) => {
    const { invites, changes } = new Harness();
    invites.fails = Harness.refusal(status, code);

    const stale = { kind: 'stale', message };
    await expect(changes.revoke({ id: 'i1' })).resolves.toEqual(stale);
    await expect(changes.create({ role: 'owner' })).resolves.toEqual(stale);
  });

  it('says what didn’t happen for any other failure', async () => {
    const { invites, changes } = new Harness();
    invites.fails = new TypeError('offline');

    await expect(changes.create({ role: 'member' })).resolves.toEqual({
      kind: 'failed',
      message: 'Couldn’t create the invite',
    });
    await expect(changes.revoke({ id: 'i1' })).resolves.toEqual({
      kind: 'failed',
      message: 'Couldn’t revoke the invite',
    });
  });
});
