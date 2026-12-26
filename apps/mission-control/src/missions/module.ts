import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { AuthModule } from '#src/auth/module.ts';
import {
  DrizzleServicePrincipalRepository,
  type ServicePrincipalRepository,
} from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { MemoryModule } from '#src/memory/module.ts';
import type { MissionChats } from '#src/missions/contracts/mission-chat.ts';
import type { MissionTaskStops } from '#src/missions/contracts/mission-stop.ts';
import { ObjectiveMissionRoutes } from '#src/missions/exposures/objective-mission-routes/objective-mission-routes.ts';
import { MissionReportRoutes } from '#src/missions/exposures/mission-report-routes/mission-report-routes.ts';
import { MissionStopRoutes } from '#src/missions/exposures/mission-stop-routes/mission-stop-routes.ts';
import { ObjectiveMissionStopRoutes } from '#src/missions/exposures/objective-mission-stop-routes/objective-mission-stop-routes.ts';
import {
  DrizzleMissionStatusRepository,
  type MissionStatusRepository,
} from '#src/missions/repositories/mission-statuses/mission-status-repository.ts';
import {
  DrizzleMissionStopRepository,
  type MissionStopRepository,
} from '#src/missions/repositories/mission-stops/mission-stop-repository.ts';
import { PublishingMissionReportIngest } from '#src/missions/services/mission-report-ingest/mission-report-ingest.ts';
import { PrincipalMissionStopHandoff } from '#src/missions/services/mission-stop-handoff/mission-stop-handoff.ts';
import { StoredMissionStopRequests } from '#src/missions/services/mission-stop-requests/mission-stop-requests.ts';
import { MissionUpdates } from '#src/missions/services/mission-updates/mission-updates.ts';
import { StoredObjectiveMissions } from '#src/missions/services/objective-missions/objective-missions.ts';
import {
  DrizzleObjectiveRecordReader,
  type ObjectiveRecordReader,
} from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const missionsModulePropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  statuses:
    z.custom<Pick<MissionStatusRepository, 'upsert' | 'find' | 'latestFor'>>(),
  resumes: z.custom<MemoryModule['resumes']>(),
  stops: z.custom<MissionStopRepository>(),
  objectives: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  liveEvents: z.custom<LiveEvents>(),
  missionTasks: z.custom<MissionTaskStops>(),
  missionChats: z.custom<MissionChats>(),
});

/**
 * Where missions stand: `POST /api/agents/:reporterName/missions` takes the `mission.status`
 * snapshot a forwarder carries from an orchestrating session, keeps the newest one per owner,
 * repository and scope, and announces `mission.updated` to the owner when it changes. A report from
 * another session than the kept one's also records a resume of its scope.
 * `GET /objectives/:id/mission` reads the person's latest snapshot over one of their active
 * workspace's objectives, an epic with none getting its initiative's, beside the chat of the
 * workspace's mission task on it, and `POST /objectives/:id/mission/stop` queues an `agent.stop`
 * for its session, which the forwarder of the key that reported the mission collects from `GET
 * /api/agents/:reporterName/mailbox/stops` and acknowledges. When the person has an open mission
 * task for the objective, or their workspace does, that route stops the task instead.
 */
export class MissionsModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;

  constructor(input: z.input<typeof missionsModulePropsSchema>) {
    const props = missionsModulePropsSchema.parse(input);
    const routes = new MissionReportRoutes({
      authentication: props.authentication,
      ingest: new PublishingMissionReportIngest({
        statuses: props.statuses,
        resumes: props.resumes,
        principals: props.principals,
        liveEvents: props.liveEvents,
      }),
    });
    const updates = new MissionUpdates({ liveEvents: props.liveEvents });
    const missions = new StoredObjectiveMissions({
      objectives: props.objectives,
      statuses: props.statuses,
      stops: props.stops,
    });
    const objectiveRoutes = new ObjectiveMissionRoutes({
      identity: props.identity,
      workspaces: props.workspaces,
      missions,
      chats: props.missionChats,
    });
    const stopRequestRoutes = new ObjectiveMissionStopRoutes({
      identity: props.identity,
      workspaces: props.workspaces,
      stops: new StoredMissionStopRequests({
        missions,
        stops: props.stops,
        updates,
        missionTasks: props.missionTasks,
      }),
    });
    const stopRoutes = new MissionStopRoutes({
      authentication: props.authentication,
      handoff: new PrincipalMissionStopHandoff({
        stops: props.stops,
        updates,
      }),
    });
    this.plugin = async (app) => {
      routes.register(app);
      objectiveRoutes.register(app);
      stopRequestRoutes.register(app);
      stopRoutes.register(app);
    };
  }

  /** Wires the module from what the composition root already holds. Snapshots and stops are stored in `database`, and objectives are read from it. */
  static on(props: {
    database: Database;
    auth: Pick<AuthModule, 'agentAuthentication' | 'identity'>;
    liveEvents: LiveEvents;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
    memory: Pick<MemoryModule, 'resumes'>;
    missionTasks: MissionTaskStops;
    missionChats: MissionChats;
  }): MissionsModule {
    const { database } = props;
    return new MissionsModule({
      authentication: props.auth.agentAuthentication,
      identity: props.auth.identity,
      workspaces: props.workspaces,
      statuses: new DrizzleMissionStatusRepository({ database }),
      resumes: props.memory.resumes,
      stops: new DrizzleMissionStopRepository({ database }),
      objectives: new DrizzleObjectiveRecordReader({ database }),
      principals: new DrizzleServicePrincipalRepository({ database }),
      liveEvents: props.liveEvents,
      missionTasks: props.missionTasks,
      missionChats: props.missionChats,
    });
  }
}
