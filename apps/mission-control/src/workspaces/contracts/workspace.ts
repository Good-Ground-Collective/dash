import { z } from 'zod';

import { workspaceRoleSchema } from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';

export const workspaceNameSchema = z.string().trim().min(1).max(200);

export const workspaceMembershipSchema = z.object({
  workspaceId: z.uuid(),
  userId: z.uuid(),
  role: workspaceRoleSchema,
  lastUsedAt: z
    .date()
    .nullable()
    .describe('When the person last used the workspace, once recorded.'),
});

export type WorkspaceMembership = z.infer<typeof workspaceMembershipSchema>;

/** A workspace as one of its members sees it. */
export const personWorkspaceSchema = workspaceMembershipSchema
  .pick({ role: true, lastUsedAt: true })
  .extend({ id: z.uuid(), name: workspaceNameSchema });

export type PersonWorkspace = z.infer<typeof personWorkspaceSchema>;
