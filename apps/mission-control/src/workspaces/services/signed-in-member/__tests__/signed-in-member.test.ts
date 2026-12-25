import { describe, expect, it } from 'vitest';

import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { MemberProbe } from '#src/workspaces/__tests__/support/member-probe.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import type { ActiveMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

class Members {
  readonly accounts = new ServiceAccountHarness();

  async of(cookie: string): Promise<ActiveMember | null> {
    return MemberProbe.ask({
      identity: this.accounts.auth.identity,
      workspaces: this.accounts.workspaces,
      headers: { cookie },
    });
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
