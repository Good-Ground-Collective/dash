import { expect, it } from 'vitest';

import { workspacePeople } from '#src/workspaces/__tests__/support/workspace-people.ts';
import { WorkspaceMemberExistsError } from '#src/workspaces/errors.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const { ada, grace } = workspacePeople;

/** What every `WorkspaceRepository` does, run against each implementation. */
export class WorkspaceCases {
  static define(repository: () => WorkspaceRepository): void {
    WorkspaceCases.defineCreating(repository);
    WorkspaceCases.defineJoining(repository);
  }

  private static defineCreating(repository: () => WorkspaceRepository): void {
    it('creates a workspace with its owner', async () => {
      const created = await repository().create({
        name: 'Analytical Engines',
        ownerUserId: ada,
      });

      expect(created).toEqual({
        id: expect.any(String),
        name: 'Analytical Engines',
        role: 'owner',
        lastUsedAt: null,
      });
      expect(await repository().listForPerson({ userId: ada })).toEqual([
        created,
      ]);
      expect(
        await repository().membership({
          userId: ada,
          workspaceId: created.id,
        }),
      ).toEqual({
        workspaceId: created.id,
        userId: ada,
        role: 'owner',
        lastUsedAt: null,
      });
    });

    it('shows a person only the workspaces they are in, oldest first', async () => {
      const first = await repository().create({
        name: 'Zeta',
        ownerUserId: ada,
      });
      const second = await repository().create({
        name: 'Alpha',
        ownerUserId: ada,
      });

      expect(await repository().listForPerson({ userId: ada })).toEqual([
        first,
        second,
      ]);
      expect(await repository().listForPerson({ userId: grace })).toEqual([]);
      expect(
        await repository().membership({
          userId: grace,
          workspaceId: first.id,
        }),
      ).toBeNull();
    });
  }

  private static defineJoining(repository: () => WorkspaceRepository): void {
    it('adds a member with a role', async () => {
      const { id } = await repository().create({
        name: 'Analytical Engines',
        ownerUserId: ada,
      });

      const added = await repository().addMember({
        workspaceId: id,
        userId: grace,
        role: 'member',
      });

      expect(added).toEqual({
        workspaceId: id,
        userId: grace,
        role: 'member',
        lastUsedAt: null,
      });
      expect(await repository().listForPerson({ userId: grace })).toEqual([
        {
          id,
          name: 'Analytical Engines',
          role: 'member',
          lastUsedAt: null,
        },
      ]);
    });

    it('refuses a second membership and keeps the first role', async () => {
      const { id } = await repository().create({
        name: 'Analytical Engines',
        ownerUserId: ada,
      });

      await expect(
        repository().addMember({
          workspaceId: id,
          userId: ada,
          role: 'member',
        }),
      ).rejects.toBeInstanceOf(WorkspaceMemberExistsError);
      expect(
        await repository().membership({ userId: ada, workspaceId: id }),
      ).toMatchObject({ role: 'owner' });
    });
  }
}
