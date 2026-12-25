import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { workspaceRolePermissions } from '#src/workspaces/definitions/workspace-roles/workspace-role-permissions.ts';
import { WorkspaceRoutes } from '#src/workspaces/exposures/workspace-routes/workspace-routes.ts';
import {
  DrizzleWorkspaceRepository,
  type WorkspaceRepository,
} from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';
import {
  RoleBasedWorkspaceAuthorization,
  type WorkspaceAuthorization,
} from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

const workspacesModulePropsSchema = z.object({
  workspaces: z.custom<WorkspaceRepository>(),
  identity: z.custom<Pick<Identity, 'session' | 'switchWorkspace'>>(),
});

/** The workspaces people work in, and who is in each. People list theirs and switch between them, and other modules ask `authorization` what a person may do in one. */
export class WorkspacesModule implements HttpModule {
  readonly workspaces: WorkspaceRepository;
  readonly authorization: WorkspaceAuthorization;
  readonly plugin: FastifyPluginAsyncZod;

  constructor(input: z.input<typeof workspacesModulePropsSchema>) {
    const props = workspacesModulePropsSchema.parse(input);
    this.workspaces = props.workspaces;
    this.authorization = new RoleBasedWorkspaceAuthorization({
      member: new SignedInMember(props),
      roles: workspaceRolePermissions,
    });
    const routes = new WorkspaceRoutes({
      ...props,
      roles: workspaceRolePermissions,
    });
    this.plugin = async (app) => {
      routes.register(app);
    };
  }

  /** Wires the module from what the composition root already holds. Workspaces are stored in `database`. */
  static on(props: {
    database: Database;
    auth: { identity: Pick<Identity, 'session' | 'switchWorkspace'> };
  }): WorkspacesModule {
    return new WorkspacesModule({
      workspaces: new DrizzleWorkspaceRepository({ database: props.database }),
      identity: props.auth.identity,
    });
  }
}
