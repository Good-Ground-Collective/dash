import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type { ClaudeTokenSelection } from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import { DrizzleBenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import { DrizzleObjectiveLinkReader } from '#src/objectives/repositories/objective-records/objective-link-reader.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { MissionStartRoutes } from '#src/tasks/missions/exposures/mission-start-routes/mission-start-routes.ts';
import { DrizzleMissionTaskRepository } from '#src/tasks/missions/repositories/mission-tasks/mission-task-repository.ts';
import {
  type MissionStart,
  StoredMissionStart,
} from '#src/tasks/missions/services/mission-start/mission-start.ts';
import { DrizzleResearchThreadRepository } from '#src/tasks/repositories/research-threads/research-thread-repository.ts';
import { DrizzleTaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';
import { ReportedBenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import { StoredObjectiveLinks } from '#src/tasks/services/objective-links/objective-links.ts';
import { PrincipalOwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import type { TaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import { AgentTaskRouting } from '#src/tasks/services/task-routing/task-routing.ts';
import { DrizzleBenchSlotsModule } from '#src/tasks/slots/module.ts';

const taskMissionsModulePropsSchema = z.object({
  missions: z.custom<MissionStart>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/** Missions: chats that run an initiative or epic to its end. `POST /objectives/:id/mission/start` starts one. */
export class TaskMissionsModule implements HttpModule {
  readonly plugin: FastifyPluginAsyncZod;

  constructor(input: z.input<typeof taskMissionsModulePropsSchema>) {
    const routes = new MissionStartRoutes(
      taskMissionsModulePropsSchema.parse(input),
    );
    this.plugin = async (app) => {
      routes.register(app);
    };
  }

  /** Wires the module from what the composition root already holds. `changes` is the tasks module's, so a started mission is heard of like any other task. */
  static on(props: {
    database: Database;
    auth: { identity: Pick<Identity, 'session'> };
    agents: AgentProfileLookup;
    tokenLoans: Pick<ClaudeTokenSelection, 'isLent'>;
    changes: TaskChanges;
  }): TaskMissionsModule {
    const { database, agents } = props;
    const principals = new DrizzleServicePrincipalRepository({ database });
    const benches = new PrincipalOwnedTaskBenches({
      principals,
      settings: new DrizzleTaskSettingsRepository({ database }),
    });
    return new TaskMissionsModule({
      identity: props.auth.identity,
      missions: new StoredMissionStart({
        objectives: new StoredObjectiveLinks({
          objectives: new DrizzleObjectiveLinkReader({ database }),
        }),
        routing: new AgentTaskRouting({ benches, agents }),
        capabilities: new ReportedBenchCapabilities({
          principals,
          states: new DrizzleBenchStateRepository({ database }),
        }),
        tokenLoans: props.tokenLoans,
        slots: DrizzleBenchSlotsModule.on({ database }).slots,
        missions: new DrizzleMissionTaskRepository({ database }),
        announcements: new ThreadedTaskAnnouncements({
          threads: new DrizzleResearchThreadRepository({ database }),
          changes: props.changes,
        }),
      }),
    });
  }
}
