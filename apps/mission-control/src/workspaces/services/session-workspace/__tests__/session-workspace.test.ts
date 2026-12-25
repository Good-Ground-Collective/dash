import { describe, expect, it } from 'vitest';

import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { workspaceRoleSchema } from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';

/** Ada in two workspaces, having joined `older` before `newer`. */
class TwoMemberships {
  readonly accounts = new ServiceAccountHarness();
  readonly older = crypto.randomUUID();
  readonly newer = crypto.randomUUID();
  private personId = '';

  async join(props: {
    olderUsedAt: Date | null;
    newerUsedAt: Date | null;
  }): Promise<void> {
    await this.accounts.signIn({ inNoWorkspace: true });
    this.personId = this.accounts.personIdOf({ email: 'ada@example.com' });
    this.accounts.tables.workspaceMember.push(
      this.membership({
        workspaceId: this.newer,
        lastUsedAt: props.newerUsedAt,
        createdAt: new Date('2026-02-01T00:00:00Z'),
      }),
      this.membership({
        workspaceId: this.older,
        lastUsedAt: props.olderUsedAt,
        createdAt: new Date('2026-01-01T00:00:00Z'),
      }),
    );
  }

  async signInAgain(): Promise<string | null | undefined> {
    const context = await this.accounts.auth.identity.auth.$context;
    const session = await context.internalAdapter.createSession(this.personId);
    const identity = await context.internalAdapter.findSession(session.token);
    return identity?.session['activeWorkspaceId'];
  }

  private membership(props: {
    workspaceId: string;
    lastUsedAt: Date | null;
    createdAt: Date;
  }) {
    return {
      ...props,
      userId: this.personId,
      role: workspaceRoleSchema.enum.member,
    };
  }
}

describe('a new session’s active workspace', () => {
  it('is the one the person used most recently', async () => {
    const world = new TwoMemberships();
    await world.join({
      olderUsedAt: new Date('2026-03-01T00:00:00Z'),
      newerUsedAt: new Date('2026-04-01T00:00:00Z'),
    });

    await expect(world.signInAgain()).resolves.toBe(world.newer);
  });

  it('is a used one over an unused one joined earlier', async () => {
    const world = new TwoMemberships();
    await world.join({
      olderUsedAt: null,
      newerUsedAt: new Date('2026-04-01T00:00:00Z'),
    });

    await expect(world.signInAgain()).resolves.toBe(world.newer);
  });

  it('is the one joined first when none has been used', async () => {
    const world = new TwoMemberships();
    await world.join({ olderUsedAt: null, newerUsedAt: null });

    await expect(world.signInAgain()).resolves.toBe(world.older);
  });
});
