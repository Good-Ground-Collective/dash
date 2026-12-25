import { beforeEach, expect, it } from 'vitest';

import { workspacePeople } from '#src/workspaces/__tests__/support/workspace-people.ts';
import type { WorkspaceInviteRepository } from '#src/workspaces/repositories/workspace-invites/workspace-invite-repository.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const { ada, grace } = workspacePeople;
const hour = 60 * 60 * 1000;

/** The repositories a case runs against, sharing one store. */
export interface InviteStores {
  invites: WorkspaceInviteRepository;
  workspaces: WorkspaceRepository;
}

/** What every `WorkspaceInviteRepository` does, run against each implementation. Ada owns the workspace each case invites into. */
export class WorkspaceInviteCases {
  static define(stores: () => InviteStores): void {
    let workspaceId = '';
    beforeEach(async () => {
      const created = await stores().workspaces.create({
        name: 'Analytical Engines',
        ownerUserId: ada,
      });
      workspaceId = created.id;
    });
    const invite = (
      props: { tokenHash?: string; expiresAt?: Date } = {},
    ): ReturnType<WorkspaceInviteRepository['create']> =>
      stores().invites.create({
        workspaceId,
        role: 'member',
        tokenHash: props.tokenHash ?? 'hash',
        createdBy: ada,
        expiresAt: props.expiresAt ?? new Date(Date.now() + hour),
      });

    WorkspaceInviteCases.defineRedeeming({
      stores,
      invite,
      workspaceId: () => workspaceId,
    });
    WorkspaceInviteCases.defineManaging({
      stores,
      invite,
      workspaceId: () => workspaceId,
    });
    WorkspaceInviteCases.defineListing({
      stores,
      invite,
      workspaceId: () => workspaceId,
    });
  }

  private static defineRedeeming(props: {
    stores: () => InviteStores;
    invite: (values?: {
      tokenHash?: string;
      expiresAt?: Date;
    }) => Promise<{ id: string }>;
    workspaceId: () => string;
  }): void {
    const { stores, invite, workspaceId } = props;

    it('redeems once, making the person a member with the invite’s role', async () => {
      await invite();

      await expect(
        stores().invites.redeem({ tokenHash: 'hash', userId: grace }),
      ).resolves.toEqual({ workspaceId: workspaceId() });
      await expect(
        stores().invites.redeem({ tokenHash: 'hash', userId: grace }),
      ).resolves.toBeNull();

      expect(
        await stores().workspaces.membership({
          userId: grace,
          workspaceId: workspaceId(),
        }),
      ).toMatchObject({ role: 'member' });
    });

    it('spends the invite of someone already in the workspace and keeps their role', async () => {
      const { id } = await invite();

      await expect(
        stores().invites.redeem({ tokenHash: 'hash', userId: ada }),
      ).resolves.toEqual({ workspaceId: workspaceId() });

      expect(
        await stores().workspaces.membership({
          userId: ada,
          workspaceId: workspaceId(),
        }),
      ).toMatchObject({ role: 'owner' });
      expect(
        await stores().invites.findInWorkspace({
          id,
          workspaceId: workspaceId(),
        }),
      ).toMatchObject({ usedAt: expect.any(Date) });
    });

    it('redeems nothing once the invite has expired', async () => {
      await invite({ expiresAt: new Date(Date.now() - 1000) });

      await expect(
        stores().invites.redeem({ tokenHash: 'hash', userId: grace }),
      ).resolves.toBeNull();

      expect(
        await stores().workspaces.listForPerson({ userId: grace }),
      ).toEqual([]);
    });
  }

  private static defineManaging(props: {
    stores: () => InviteStores;
    invite: (values?: {
      tokenHash?: string;
      expiresAt?: Date;
    }) => Promise<{ id: string }>;
    workspaceId: () => string;
  }): void {
    const { stores, invite, workspaceId } = props;

    it('redeems nothing once the invite is revoked, and revokes it only once', async () => {
      const { id } = await invite();
      const revoke = (): Promise<boolean> =>
        stores().invites.revoke({ id, workspaceId: workspaceId() });

      await expect(revoke()).resolves.toBe(true);
      await expect(revoke()).resolves.toBe(false);
      await expect(
        stores().invites.redeem({ tokenHash: 'hash', userId: grace }),
      ).resolves.toBeNull();
    });

    it('doesn’t revoke a used invite', async () => {
      const { id } = await invite();
      await stores().invites.redeem({ tokenHash: 'hash', userId: grace });

      await expect(
        stores().invites.revoke({ id, workspaceId: workspaceId() }),
      ).resolves.toBe(false);
      expect(
        await stores().invites.findInWorkspace({
          id,
          workspaceId: workspaceId(),
        }),
      ).toMatchObject({ revokedAt: null });
    });
  }

  private static defineListing(props: {
    stores: () => InviteStores;
    invite: (values?: {
      tokenHash?: string;
      expiresAt?: Date;
    }) => Promise<{ id: string }>;
    workspaceId: () => string;
  }): void {
    const { stores, invite, workspaceId } = props;

    it('keeps one workspace’s invites from another', async () => {
      const { id } = await invite();
      const other = await stores().workspaces.create({
        name: 'Compilers',
        ownerUserId: grace,
      });

      await expect(
        stores().invites.revoke({ id, workspaceId: other.id }),
      ).resolves.toBe(false);
      await expect(
        stores().invites.findInWorkspace({ id, workspaceId: other.id }),
      ).resolves.toBeNull();
      await expect(
        stores().invites.listOpen({ workspaceId: other.id }),
      ).resolves.toEqual([]);
    });

    it('lists only the invites that can still be redeemed', async () => {
      const open = await invite({ tokenHash: 'open' });
      await invite({
        tokenHash: 'expired',
        expiresAt: new Date(Date.now() - 1000),
      });
      const revoked = await invite({ tokenHash: 'revoked' });
      await invite({ tokenHash: 'used' });
      await stores().invites.revoke({
        id: revoked.id,
        workspaceId: workspaceId(),
      });
      await stores().invites.redeem({ tokenHash: 'used', userId: grace });

      await expect(
        stores().invites.listOpen({ workspaceId: workspaceId() }),
      ).resolves.toEqual([open]);
    });

    it('finds an invite by its token’s hash with the workspace’s name', async () => {
      await invite();

      await expect(
        stores().invites.findByTokenHash({ tokenHash: 'hash' }),
      ).resolves.toMatchObject({ workspaceName: 'Analytical Engines' });
      await expect(
        stores().invites.findByTokenHash({ tokenHash: 'other' }),
      ).resolves.toBeNull();
    });
  }
}
