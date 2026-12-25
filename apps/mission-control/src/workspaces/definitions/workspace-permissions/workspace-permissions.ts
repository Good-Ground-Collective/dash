import { z } from 'zod';

/** Something a person may be allowed to do in a workspace, written `<resource>:<action>`. Checks name one of these rather than a role, so a role can be any set of them. */
export const workspacePermissionSchema = z.enum([
  'workspace:rename',
  'workspace:delete',
  'members:manage',
  'invites:manage',
  'roles:assign',
  'settings:edit',
  'connections:manage',
]);

export type WorkspacePermission = z.infer<typeof workspacePermissionSchema>;
