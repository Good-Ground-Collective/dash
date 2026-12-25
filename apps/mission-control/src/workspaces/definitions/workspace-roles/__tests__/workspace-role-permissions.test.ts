import { describe, expect, it } from 'vitest';

import { workspacePermissionSchema } from '#src/workspaces/definitions/workspace-permissions/workspace-permissions.ts';
import { workspaceRolePermissions } from '#src/workspaces/definitions/workspace-roles/workspace-role-permissions.ts';

describe('workspace role permissions', () => {
  it('gives an owner every permission', () => {
    expect(workspaceRolePermissions.permissionsOf('owner')).toEqual(
      workspacePermissionSchema.options,
    );
  });

  it('gives a member none', () => {
    expect(workspaceRolePermissions.permissionsOf('member')).toEqual([]);
  });
});
