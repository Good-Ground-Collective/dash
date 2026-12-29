import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { MembershipRoutes } from '#src/workspaces/exposures/membership-routes/membership-routes.ts';
import { InviteRoutes } from '#src/workspaces/exposures/invite-routes/invite-routes.ts';
import { WorkspaceRoutes } from '#src/workspaces/exposures/workspace-routes/workspace-routes.ts';
import { WorkspaceSettingsRoutes } from '#src/workspaces/exposures/workspace-settings-routes/workspace-settings-routes.ts';
import {
  DrizzleWorkspaceInviteRepository,
  type WorkspaceInviteRepository,
} from '#src/workspaces/repositories/workspace-invites/workspace-invite-repository.ts';
import {
  DrizzleWorkspaceRepository,
  type WorkspaceRepository,
} from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  DrizzleWorkspaceAdministrationRepository,
  type WorkspaceAdministrationRepository,
} from '#src/workspaces/repositories/workspace-administration/workspace-administration-repository.ts';
import { DrizzleWorkspaceSettingsRepository } from '#src/workspaces/repositories/workspace-settings/workspace-settings-repository.ts';
import {
  InProcessMembershipChanges,
  type MembershipChanges,
} from '#src/workspaces/services/membership-changes/membership-changes.ts';
import { StoredInviteLinks } from '#src/workspaces/services/invite-links/invite-links.ts';
import {
  RoleBasedWorkspaceAuthorization,
  type WorkspaceAuthorization,
} from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';
import { LiveWorkspaceSettingsUpdates } from '#src/workspaces/services/workspace-settings-updates/workspace-settings-updates.ts';
import {
  StoredWorkspaceSettings,
  type WorkspaceSettings,
} from '#src/workspaces/services/workspace-settings/workspace-settings.ts';

const workspacesModulePropsSchema = z.object({
  workspaces: z.custom<WorkspaceRepository>(),
  invites: z.custom<WorkspaceInviteRepository>(),
  administration: z.custom<WorkspaceAdministrationRepository>(),
  changes: z.custom<MembershipChanges>(),
  settings: z.custom<WorkspaceSettings>(),
  identity:
    z.custom<
      Pick<Identity, 'session' | 'switchWorkspace' | 'assertFreshSignIn'>
    >(),
});

/** What another module needs to know who is signed in and what they may do in a workspace. */
export interface WorkspaceGuards {
  identity: Pick<Identity, 'session'>;
  workspaces: WorkspaceRepository;
  authorization: WorkspaceAuthorization;
}

/** The workspaces people work in, and who is in each. People make workspaces, list theirs, switch between them and leave them, owners run them and invite others by single-use link, `membershipChanges` tells of departures, and other modules ask `authorization` what a person may do in one. */
export class WorkspacesModule implements HttpModule {
  readonly workspaces: WorkspaceRepository;
  readonly authorization: WorkspaceAuthorization;
  /** Where the parts that hold something for a person hear that they left a workspace. */
  readonly membershipChanges: MembershipChanges;
  readonly plugin: FastifyPluginAsyncZod;
  private readonly identity: Pick<Identity, 'session'>;
  private readonly workspaceSettings: WorkspaceSettings;

  constructor(input: z.input<typeof workspacesModulePropsSchema>) {
    const props = workspacesModulePropsSchema.parse(input);
    this.identity = props.identity;
    this.workspaces = props.workspaces;
    this.membershipChanges = props.changes;
    this.workspaceSettings = props.settings;
    this.authorization = new RoleBasedWorkspaceAuthorization(props);
    const routes = new WorkspaceRoutes(props);
    const inviteRoutes = new InviteRoutes({
      ...props,
      authorization: this.authorization,
      links: new StoredInviteLinks({ invites: props.invites }),
    });
    const membershipRoutes = new MembershipRoutes({
      ...props,
      authorization: this.authorization,
    });
    this.plugin = async (app) => {
      routes.register(app);
      inviteRoutes.register(app);
      membershipRoutes.register(app);
    };
  }

  guards(): WorkspaceGuards {
    return {
      identity: this.identity,
      workspaces: this.workspaces,
      authorization: this.authorization,
    };
  }

  /** What each workspace chose for itself, over the deployment's defaults. */
  settings(): WorkspaceSettings {
    return this.workspaceSettings;
  }

  /**
   * The settings routes, served apart from `plugin` because they publish to live events, which are
   * built after this module.
   */
  settingsHttpModule(props: { liveEvents: LiveEvents }): HttpModule {
    const routes = new WorkspaceSettingsRoutes({
      ...this.guards(),
      settings: this.workspaceSettings,
      updates: new LiveWorkspaceSettingsUpdates(props),
    });
    return {
      plugin: async (app) => {
        routes.register(app);
      },
    };
  }

  /** Wires the module from what the composition root already holds. Workspaces are stored in `database`. */
  static on(props: {
    database: Database;
    config: Pick<AppConfig, 'budgetDefaults' | 'briefingModels'>;
    auth: {
      identity: Pick<
        Identity,
        'session' | 'switchWorkspace' | 'assertFreshSignIn'
      >;
    };
  }): WorkspacesModule {
    return new WorkspacesModule({
      workspaces: new DrizzleWorkspaceRepository({ database: props.database }),
      invites: new DrizzleWorkspaceInviteRepository({
        database: props.database,
      }),
      administration: new DrizzleWorkspaceAdministrationRepository({
        database: props.database,
      }),
      changes: new InProcessMembershipChanges(),
      settings: new StoredWorkspaceSettings({
        repository: new DrizzleWorkspaceSettingsRepository({
          database: props.database,
        }),
        budgetDefaults: props.config.budgetDefaults,
        briefingModels: [
          props.config.briefingModels[0].model,
          ...props.config.briefingModels.slice(1).map(({ model }) => model),
        ],
      }),
      identity: props.auth.identity,
    });
  }
}
