import { NeedsYouRoutes } from '#src/agents/exposures/needs-you/needs-you-routes.ts';
import { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { DrizzleSessionStarters } from '#src/tasks/repositories/session-starters/session-starters.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

/** `GET /api/needs-you` over a deployment's database, so a test can read what a person is listed. */
export class NeedsYouReading {
  static module(props: {
    database: Database;
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }): HttpModule {
    const { database } = props;
    const routes = new NeedsYouRoutes({
      items: new DrizzleNeedsYouItemRepository({
        database,
        thumbnailOrigin: null,
      }),
      principals: new DrizzleServicePrincipalRepository({ database }),
      liveEvents: new InProcessLiveEvents(),
      identity: props.identity,
      workspaces: props.workspaces,
      starters: new DrizzleSessionStarters({ database }),
    });
    return {
      plugin: async (app) => {
        routes.register(app);
      },
    };
  }
}
