import { describe, expect, it } from 'vitest';

import {
  fakeGuestInspection,
  fakeGuestToken,
  InMemoryGithubGuestRepository,
} from '#src/connections/__tests__/support/github-guest/github-guest-support.ts';
import { SealedGithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const secret = 'github-guest-secret-that-is-at-least-32-characters';
const ada = '00000000-0000-4000-8000-00000000000a';
const otherWorkspaceId = '00000000-0000-4000-8000-0000000000b0';

class Held {
  static vault(
    props: { guests?: InMemoryGithubGuestRepository; secret?: string } = {},
  ) {
    return new SealedGithubGuestVault({
      guests: props.guests ?? new InMemoryGithubGuestRepository(),
      cipher: new AesGcmTokenCipher({ secret: props.secret ?? secret }),
    });
  }

  static async hold(
    vault: SealedGithubGuestVault,
    workspaceId: string = foundingWorkspaceId,
    token = fakeGuestToken,
  ) {
    const held = await vault.hold({
      userId: ada,
      workspaceId,
      organization: fakeGuestInspection.organization,
      viewerLogin: fakeGuestInspection.viewerLogin,
      token,
      expiresAt: new Date('2026-12-31T00:00:00Z'),
    });
    if (held === null) {
      throw new TypeError('The organization was already held');
    }
    return held;
  }
}

describe('SealedGithubGuestVault', () => {
  it('opens the token it holds and lists only what it may say without opening it', async () => {
    const vault = Held.vault();

    const held = await Held.hold(vault);

    expect(await vault.open({ connectionId: held.connectionId })).toEqual({
      organization: 'acme-widgets',
      viewerLogin: 'ada-example',
      token: fakeGuestToken,
    });
    expect(await vault.list({ workspaceId: foundingWorkspaceId })).toEqual([
      {
        connectionId: held.connectionId,
        organization: 'acme-widgets',
        viewerLogin: 'ada-example',
        lastFour: 'wxyz',
        fineGrained: false,
        reviewAccess: 'unknown',
        expiresAt: '2026-12-31T00:00:00.000Z',
        checkedAt: expect.any(String),
        connectedAt: expect.any(String),
      },
    ]);
  });

  it('keeps no readable copy of the token at rest', async () => {
    const guests = new InMemoryGithubGuestRepository();

    await Held.hold(Held.vault({ guests }));

    const [row] = [...guests.rows.values()];
    expect(row?.sealedToken).not.toContain(fakeGuestToken);
    expect(JSON.stringify(row)).not.toContain(fakeGuestToken);
  });

  it('holds an organization once for each person in a workspace and says so when it is held already', async () => {
    const vault = Held.vault();
    await Held.hold(vault);

    expect(
      await vault.hold({
        userId: ada,
        workspaceId: foundingWorkspaceId,
        organization: fakeGuestInspection.organization,
        viewerLogin: 'ada-example',
        token: 'github_pat_another_synthetic',
        expiresAt: null,
      }),
    ).toBeNull();
    expect(await Held.hold(vault, otherWorkspaceId)).toMatchObject({
      organization: 'acme-widgets',
    });
  });
});

describe('SealedGithubGuestVault review access', () => {
  it('starts unknown, remembers what a review attempt showed, and starts again when the token is held again', async () => {
    const vault = Held.vault();
    const held = await Held.hold(vault);
    const { connectionId } = held;

    const before = await vault.reviewAccess({ connectionId });
    await vault.recordReviewAccess({ connectionId, access: 'missing' });
    const after = await vault.reviewAccess({ connectionId });
    await vault.discard({ workspaceId: foundingWorkspaceId, connectionId });
    const again = await Held.hold(vault);

    expect(before).toEqual({
      viewerLogin: 'ada-example',
      reviewAccess: 'unknown',
    });
    expect(after).toEqual({
      viewerLogin: 'ada-example',
      reviewAccess: 'missing',
    });
    expect(again.reviewAccess).toBe('unknown');
  });

  it('answers null for a connection it does not hold', async () => {
    expect(
      await Held.vault().reviewAccess({
        connectionId: '00000000-0000-4000-8000-000000000099',
      }),
    ).toBeNull();
  });
});

describe('SealedGithubGuestVault token kind', () => {
  it('lists a fine-grained token kept from before as fine-grained', async () => {
    const guests = new InMemoryGithubGuestRepository();
    const held = await Held.hold(
      Held.vault({ guests }),
      foundingWorkspaceId,
      'github_pat_synthetic_old',
    );

    expect(
      await Held.vault({ guests }).list({ workspaceId: foundingWorkspaceId }),
    ).toMatchObject([{ fineGrained: true }]);
    expect(held.fineGrained).toBe(true);
  });

  it('lists a token that no longer opens as classic', async () => {
    const guests = new InMemoryGithubGuestRepository();
    await Held.hold(
      Held.vault({ guests }),
      foundingWorkspaceId,
      'github_pat_synthetic_old',
    );

    expect(
      await Held.vault({ guests, secret: `${secret}-rotated` }).list({
        workspaceId: foundingWorkspaceId,
      }),
    ).toMatchObject([{ fineGrained: false }]);
  });
});

describe('SealedGithubGuestVault opening', () => {
  it('does not open a token sealed under another secret', async () => {
    const guests = new InMemoryGithubGuestRepository();
    const held = await Held.hold(Held.vault({ guests }));

    expect(
      await Held.vault({ guests, secret: `${secret}-rotated` }).open({
        connectionId: held.connectionId,
      }),
    ).toBeNull();
  });

  it('does not open a sealed token moved to another connection', async () => {
    const guests = new InMemoryGithubGuestRepository();
    const held = await Held.hold(Held.vault({ guests }));
    const movedTo = '00000000-0000-4000-8000-000000000099';
    const row = guests.rows.get(held.connectionId);
    if (row === undefined) {
      throw new TypeError('The guest connection was not stored');
    }

    guests.rows.set(movedTo, { ...row, connectionId: movedTo });

    expect(
      await Held.vault({ guests }).open({ connectionId: movedTo }),
    ).toBeNull();
  });

  it('discards only the guest connections a workspace holds', async () => {
    const vault = Held.vault();
    const held = await Held.hold(vault);

    expect(
      await vault.discard({
        workspaceId: otherWorkspaceId,
        connectionId: held.connectionId,
      }),
    ).toBe(false);
    expect(
      await vault.discard({
        workspaceId: foundingWorkspaceId,
        connectionId: held.connectionId,
      }),
    ).toBe(true);
    expect(await vault.open({ connectionId: held.connectionId })).toBeNull();
  });
});
