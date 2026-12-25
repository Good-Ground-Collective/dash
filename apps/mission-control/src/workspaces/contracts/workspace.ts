import { z } from 'zod';

import { workspacePermissionSchema } from '#src/workspaces/definitions/workspace-permissions/workspace-permissions.ts';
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

/** The person's workspaces and the one they are acting in. */
export const myWorkspacesSchema = z.object({
  workspaces: z.array(
    personWorkspaceSchema.pick({ id: true, name: true, role: true }).extend({
      permissions: z
        .array(workspacePermissionSchema)
        .describe('What the person may do there, by their role.'),
    }),
  ),
  activeWorkspaceId: z.uuid().nullable(),
});

export type MyWorkspaces = z.infer<typeof myWorkspacesSchema>;

export const activeWorkspaceChoiceSchema = z.object({
  workspaceId: z.string().describe('One of the person’s own workspaces.'),
});

export type ActiveWorkspaceChoice = z.infer<typeof activeWorkspaceChoiceSchema>;
