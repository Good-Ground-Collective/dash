import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { InviteRoutes } from '#src/workspaces/exposures/invite-routes/invite-routes.ts';
import { WorkspaceRoutes } from '#src/workspaces/exposures/workspace-routes/workspace-routes.ts';
import {
  DrizzleWorkspaceInviteRepository,
  type WorkspaceInviteRepository,
} from '#src/workspaces/repositories/workspace-invites/workspace-invite-repository.ts';
import {
  DrizzleWorkspaceRepository,
  type WorkspaceRepository,
} from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { StoredInviteLinks } from '#src/workspaces/services/invite-links/invite-links.ts';
import {
  RoleBasedWorkspaceAuthorization,
  type WorkspaceAuthorization,
} from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

const workspacesModulePropsSchema = z.object({
  workspaces: z.custom<WorkspaceRepository>(),
  invites: z.custom<WorkspaceInviteRepository>(),
  identity: z.custom<Pick<Identity, 'session' | 'switchWorkspace'>>(),
});

/** What another module needs to know who is signed in and what they may do in a workspace. */
export interface WorkspaceGuards {
  identity: Pick<Identity, 'session'>;
  workspaces: WorkspaceRepository;
  authorization: WorkspaceAuthorization;
}

/** The workspaces people work in, and who is in each. People list theirs and switch between them, owners invite others by single-use link, and other modules ask `authorization` what a person may do in one. */
export class WorkspacesModule implements HttpModule {
  readonly workspaces: WorkspaceRepository;
  readonly authorization: WorkspaceAuthorization;
  readonly plugin: FastifyPluginAsyncZod;
  private readonly identity: Pick<Identity, 'session'>;

  constructor(input: z.input<typeof workspacesModulePropsSchema>) {
    const props = workspacesModulePropsSchema.parse(input);
    this.identity = props.identity;
    this.workspaces = props.workspaces;
    this.authorization = new RoleBasedWorkspaceAuthorization(props);
    const routes = new WorkspaceRoutes(props);
    const inviteRoutes = new InviteRoutes({
      ...props,
      authorization: this.authorization,
      links: new StoredInviteLinks({ invites: props.invites }),
    });
    this.plugin = async (app) => {
      routes.register(app);
      inviteRoutes.register(app);
    };
  }

  guards(): WorkspaceGuards {
    return {
      identity: this.identity,
      workspaces: this.workspaces,
      authorization: this.authorization,
    };
  }

  /** Wires the module from what the composition root already holds. Workspaces are stored in `database`. */
  static on(props: {
    database: Database;
    auth: { identity: Pick<Identity, 'session' | 'switchWorkspace'> };
  }): WorkspacesModule {
    return new WorkspacesModule({
      workspaces: new DrizzleWorkspaceRepository({ database: props.database }),
      invites: new DrizzleWorkspaceInviteRepository({
        database: props.database,
      }),
      identity: props.auth.identity,
    });
  }
}
