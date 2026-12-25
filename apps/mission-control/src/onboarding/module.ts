import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { DrizzleStoredInitiatives } from '#src/objectives/repositories/objective-records/stored-initiatives.ts';
import { ChecklistRoutes } from '#src/onboarding/exposures/checklist-routes/checklist-routes.ts';
import {
  type ConnectionPresence,
  type InitiativePresence,
  type SetupChecklist,
  SourcedSetupChecklist,
} from '#src/onboarding/services/setup-checklist/setup-checklist.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

/** What's left of a person's setup, read from the connections and initiatives Dash already has. Home shows it until it's all done. */
export class OnboardingModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;
  readonly checklist: SetupChecklist;

  constructor(props: {
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
    connections: ConnectionPresence;
    initiatives: InitiativePresence;
  }) {
    this.checklist = new SourcedSetupChecklist({
      connections: props.connections,
      initiatives: props.initiatives,
    });
    const routes = new ChecklistRoutes({
      checklist: this.checklist,
      identity: props.identity,
      workspaces: props.workspaces,
    });
    this.plugin = async (app) => {
      routes.register(app);
    };
  }

  /** The module over the initiatives stored in `database`, so `main.ts` doesn't wire the store itself. */
  static on(props: {
    database: Database;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
    connections: ConnectionPresence;
  }): OnboardingModule {
    return new OnboardingModule({
      identity: props.identity,
      workspaces: props.workspaces,
      connections: props.connections,
      initiatives: new DrizzleStoredInitiatives({ database: props.database }),
    });
  }
}
