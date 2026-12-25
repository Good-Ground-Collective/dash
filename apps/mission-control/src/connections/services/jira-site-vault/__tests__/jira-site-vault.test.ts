import { describe, expect, it } from 'vitest';

import {
  fakeJiraEmail,
  fakeJiraSite,
  fakeJiraToken,
  InMemoryJiraSiteRepository,
} from '#src/connections/__tests__/support/jira-site-support.ts';
import { SealedJiraSiteVault } from '#src/connections/services/jira-site-vault/jira-site-vault.ts';
import { AesGcmTokenCipher } from '#src/connections/services/token-cipher/token-cipher.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const secret = 'jira-secret-that-is-at-least-32-characters-long';
const ada = '00000000-0000-4000-8000-00000000000a';
const otherWorkspaceId = '00000000-0000-4000-8000-0000000000b0';

class Held {
  static vault(
    props: { sites?: InMemoryJiraSiteRepository; secret?: string } = {},
  ) {
    return new SealedJiraSiteVault({
      sites: props.sites ?? new InMemoryJiraSiteRepository(),
      cipher: new AesGcmTokenCipher({ secret: props.secret ?? secret }),
    });
  }

  static async hold(vault: SealedJiraSiteVault) {
    const held = await vault.hold({
      userId: ada,
      workspaceId: foundingWorkspaceId,
      site: fakeJiraSite,
      email: fakeJiraEmail,
      token: fakeJiraToken,
      accountId: 'synthetic-account-1',
      accountName: 'Dev Example',
    });
    if (held === null) {
      throw new TypeError('The site was already held');
    }
    return held;
  }
}

describe('SealedJiraSiteVault', () => {
  it('opens the credentials it holds and lists only what it may say without opening the token', async () => {
    const vault = Held.vault();

    const held = await Held.hold(vault);

    expect(await vault.open({ connectionId: held.connectionId })).toEqual({
      site: fakeJiraSite,
      email: fakeJiraEmail,
      token: fakeJiraToken,
    });
    expect(await vault.list({ workspaceId: foundingWorkspaceId })).toEqual([
      {
        connectionId: held.connectionId,
        connectedBy: ada,
        site: fakeJiraSite,
        accountName: 'Dev Example',
        lastFour: 'abcd',
        checkedAt: expect.any(String),
        connectedAt: expect.any(String),
      },
    ]);
  });

  it('keeps no readable copy of the token at rest', async () => {
    const sites = new InMemoryJiraSiteRepository();

    await Held.hold(Held.vault({ sites }));

    const [row] = [...sites.rows.values()];
    expect(row?.sealedToken).not.toContain(fakeJiraToken);
    expect(JSON.stringify(row)).not.toContain(fakeJiraToken);
  });
});

describe('SealedJiraSiteVault holding sites', () => {
  it('holds a site once for each email a person gives in a workspace and says so when it is held already', async () => {
    const vault = Held.vault();
    await Held.hold(vault);

    expect(
      await vault.hold({
        userId: ada,
        workspaceId: foundingWorkspaceId,
        site: fakeJiraSite,
        email: fakeJiraEmail,
        token: 'another-synthetic-token',
        accountId: 'synthetic-account-1',
        accountName: 'Dev Example',
      }),
    ).toBeNull();
  });

  it('does not open a token sealed under another secret', async () => {
    const sites = new InMemoryJiraSiteRepository();
    const held = await Held.hold(Held.vault({ sites }));

    expect(
      await Held.vault({ sites, secret: `${secret}-rotated` }).open({
        connectionId: held.connectionId,
      }),
    ).toBeNull();
  });

  it('does not open a sealed token moved to another connection', async () => {
    const sites = new InMemoryJiraSiteRepository();
    const held = await Held.hold(Held.vault({ sites }));
    const movedTo = '00000000-0000-4000-8000-000000000099';
    const row = sites.rows.get(held.connectionId);
    if (row === undefined) {
      throw new TypeError('The site was not stored');
    }

    sites.rows.set(movedTo, { ...row, connectionId: movedTo });

    expect(
      await Held.vault({ sites }).open({ connectionId: movedTo }),
    ).toBeNull();
  });
});

describe('SealedJiraSiteVault discarding', () => {
  it('discards only the sites a workspace holds, and says when there was none', async () => {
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
    expect(await vault.list({ workspaceId: foundingWorkspaceId })).toEqual([]);
  });
});
