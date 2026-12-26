import type { WorkspaceMember } from '#lib/api/workspaces/workspace-member-contracts.ts';

/** The active workspace's members as Settings got them: `unavailable` when they couldn't be read. */
export type WorkspaceMembersState =
  | { status: 'loaded'; members: WorkspaceMember[] }
  | { status: 'no-active-workspace' }
  | { status: 'unavailable' };
