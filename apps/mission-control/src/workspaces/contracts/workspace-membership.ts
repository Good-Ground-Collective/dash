import { z } from 'zod';

import { workspaceNameSchema } from '#src/workspaces/contracts/workspace.ts';
import { workspaceRoleSchema } from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';

export const newWorkspaceSchema = z.object({ name: workspaceNameSchema });

export const renamedWorkspaceSchema = z.object({
  id: z.uuid(),
  name: workspaceNameSchema,
});

export type RenamedWorkspace = z.infer<typeof renamedWorkspaceSchema>;

/** Someone in a workspace, as its other members see them. */
export const workspaceMemberSchema = z.object({
  userId: z.uuid(),
  name: z.string(),
  role: workspaceRoleSchema,
});

export type WorkspaceMember = z.infer<typeof workspaceMemberSchema>;

export const workspaceMembersSchema = z.object({
  members: z
    .array(workspaceMemberSchema)
    .describe('In the order they joined the workspace.'),
});

export const memberRoleChangeSchema = z.object({ role: workspaceRoleSchema });
