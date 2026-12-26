import { z } from 'zod';
import { workspaceRoleSchema } from '#lib/api/workspaces/workspace-invite-contracts.ts';

/** Someone in a workspace, as its other members see them. */
export const workspaceMemberSchema = z.object({
  userId: z.string(),
  name: z.string(),
  role: workspaceRoleSchema,
});

export const workspaceMembersSchema = z.object({
  members: z.array(workspaceMemberSchema),
});

export const renamedWorkspaceSchema = z.object({
  id: z.string(),
  name: z.string(),
});

export type WorkspaceMember = z.infer<typeof workspaceMemberSchema>;
