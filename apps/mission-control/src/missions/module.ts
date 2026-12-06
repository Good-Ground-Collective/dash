import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { AuthModule } from '#src/auth/module.ts';
import {
  DrizzleServicePrincipalRepository,
  type ServicePrincipalRepository,
} from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import { MissionReportRoutes } from '#src/missions/exposures/mission-report-routes/mission-report-routes.ts';
import {
  DrizzleMissionStatusRepository,
  type MissionStatusRepository,
} from '#src/missions/repositories/mission-statuses/mission-status-repository.ts';
import { PublishingMissionReportIngest } from '#src/missions/services/mission-report-ingest/mission-report-ingest.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const missionsModulePropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  statuses: z.custom<Pick<MissionStatusRepository, 'upsert'>>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  liveEvents: z.custom<LiveEvents>(),
});

/**
 * Where missions stand: `POST /api/agents/:reporterName/missions` takes the `mission.status`
 * snapshot a forwarder carries from an orchestrating session, keeps the newest one per owner,
 * repository and scope, and announces `mission.updated` to the owner when it changes.
 */
export class MissionsModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;

  constructor(input: z.input<typeof missionsModulePropsSchema>) {
    const props = missionsModulePropsSchema.parse(input);
    const routes = new MissionReportRoutes({
      authentication: props.authentication,
      ingest: new PublishingMissionReportIngest({
        statuses: props.statuses,
        principals: props.principals,
        liveEvents: props.liveEvents,
      }),
    });
    this.plugin = async (app) => {
      routes.register(app);
    };
  }

  /** Wires the module from what the composition root already holds. Snapshots are stored in `database`. */
  static on(props: {
    database: Database;
    auth: Pick<AuthModule, 'agentAuthentication'>;
    liveEvents: LiveEvents;
  }): MissionsModule {
    const { database } = props;
    return new MissionsModule({
      authentication: props.auth.agentAuthentication,
      statuses: new DrizzleMissionStatusRepository({ database }),
      principals: new DrizzleServicePrincipalRepository({ database }),
      liveEvents: props.liveEvents,
    });
  }
}
