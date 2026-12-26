import type {
  MyWorkspaces,
  Workspace,
} from '#lib/api/workspaces/workspace-contracts.ts';

/** The workspace the person is acting in, and what they may do there. */
export class ActiveWorkspace {
  /** `null` when the person is acting in none, or their workspaces are unknown. */
  static of(workspaces: MyWorkspaces | null): Workspace | null {
    return (
      workspaces?.workspaces.find(
        ({ id }) => id === workspaces.activeWorkspaceId,
      ) ?? null
    );
  }

  /** False when the workspaces are unknown, so controls stay hidden. */
  static permits(workspaces: MyWorkspaces | null, permission: string): boolean {
    return (
      ActiveWorkspace.of(workspaces)?.permissions.includes(permission) === true
    );
  }
}
