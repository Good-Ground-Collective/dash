import { describe, expect, it } from 'vitest';

import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { MemberProbe } from '#src/workspaces/__tests__/support/member-probe.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import type {
  ActiveMember,
  SignedInViewer,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

class Members {
  readonly accounts = new ServiceAccountHarness();

  async of(cookie: string): Promise<ActiveMember | null> {
    return MemberProbe.ask(this.asking(cookie));
  }

  async viewerOf(cookie: string): Promise<SignedInViewer | null> {
    return MemberProbe.askViewer(this.asking(cookie));
  }

  private asking(cookie: string) {
    return {
      identity: this.accounts.auth.identity,
      workspaces: this.accounts.workspaces,
      headers: { cookie },
    };
  }
}

describe('SignedInMember', () => {
  it('names the person, their active workspace and their role in it', async () => {
    const members = new Members();
    await members.accounts.signIn();
    const grace = await members.accounts.signIn({ email: 'grace@example.com' });

    await expect(members.of(grace)).resolves.toEqual({
      userId: members.accounts.personIdOf({ email: 'grace@example.com' }),
      workspaceId: foundingWorkspaceId,
      role: 'member',
    });
  });

  it('is nobody when signed out or in no workspace', async () => {
    const members = new Members();
    const cookie = await members.accounts.signIn({ inNoWorkspace: true });

    await expect(members.of('')).resolves.toBeNull();
    await expect(members.of(cookie)).resolves.toBeNull();
  });

  it('is nobody once the person has left their active workspace', async () => {
    const members = new Members();
    const cookie = await members.accounts.signIn();

    members.accounts.tables.workspaceMember.splice(0);

    await expect(members.of(cookie)).resolves.toBeNull();
  });
});

describe('SignedInMember viewers', () => {
  it('names a signed-in viewer and their active workspace', async () => {
    const members = new Members();
    const cookie = await members.accounts.signIn();

    await expect(members.viewerOf(cookie)).resolves.toEqual({
      userId: members.accounts.personIdOf({ email: 'ada@example.com' }),
      workspaceId: foundingWorkspaceId,
    });
  });

  it('gives a viewer no workspace when they have none or have left it', async () => {
    const members = new Members();
    const none = await members.accounts.signIn({ inNoWorkspace: true });
    const left = await members.accounts.signIn({ email: 'grace@example.com' });

    members.accounts.tables.workspaceMember.splice(0);

    await expect(members.viewerOf(none)).resolves.toMatchObject({
      workspaceId: null,
    });
    await expect(members.viewerOf(left)).resolves.toEqual({
      userId: members.accounts.personIdOf({ email: 'grace@example.com' }),
      workspaceId: null,
    });
  });

  it('is no viewer when signed out or for a service principal', async () => {
    const members = new Members();
    await members.accounts.signIn();
    const forged = await members.accounts.forgeSession({
      userId: await members.accounts.repository
        .create({
          id: crypto.randomUUID(),
          email: 'agent@example.com',
          name: 'Agent',
          ownerUserId: members.accounts.personIdOf({
            email: 'ada@example.com',
          }),
          workspaceId: foundingWorkspaceId,
          benchId: null,
          agentName: 'agent',
          description: 'An agent',
          hue: 'blue',
          scopes: [],
        })
        .then(() => members.accounts.tables.user.at(-1)?.id ?? ''),
    });

    await expect(members.viewerOf('')).resolves.toBeNull();
    await expect(members.viewerOf(forged)).resolves.toBeNull();
  });
});
