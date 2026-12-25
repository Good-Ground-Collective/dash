import { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

export class FoundingMembers {
  /** Workspaces held in memory in which `userIds` are members of the founding one. */
  static of(userIds: readonly string[]): InMemoryWorkspaces {
    return new InMemoryWorkspaces({
      members: userIds.map((userId) => ({
        workspaceId: foundingWorkspaceId,
        userId,
        role: 'member',
        lastUsedAt: null,
        createdAt: new Date(),
      })),
    });
  }
}
