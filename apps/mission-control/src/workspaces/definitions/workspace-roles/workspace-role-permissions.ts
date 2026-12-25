import {
  type WorkspacePermission,
  workspacePermissionSchema,
} from '#src/workspaces/definitions/workspace-permissions/workspace-permissions.ts';
import {
  type WorkspaceRole,
  workspaceRoleSchema,
} from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';

export interface WorkspaceRolePermissions {
  /** What a person with this role may do in their workspace, beyond what every member may. */
  permissionsOf(role: WorkspaceRole): readonly WorkspacePermission[];
}

/** The predefined roles. An owner holds every permission. A member holds none: what members do takes no permission. */
export class RegisteredWorkspaceRolePermissions implements WorkspaceRolePermissions {
  private readonly granted = {
    [workspaceRoleSchema.enum.owner]: workspacePermissionSchema.options,
    [workspaceRoleSchema.enum.member]: [],
  } satisfies Record<WorkspaceRole, readonly WorkspacePermission[]>;

  permissionsOf(role: WorkspaceRole): readonly WorkspacePermission[] {
    return this.granted[role];
  }
}

export const workspaceRolePermissions: WorkspaceRolePermissions =
  new RegisteredWorkspaceRolePermissions();
