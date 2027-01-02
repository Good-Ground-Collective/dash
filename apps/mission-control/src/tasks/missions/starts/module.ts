import type { AgentProfilesModule } from '#src/agent-profiles/module.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import { DrizzleConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import { DrizzleObjectiveLinkReader } from '#src/objectives/repositories/objective-records/objective-link-reader.ts';
import type { ObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { DrizzleMissionTaskRepository } from '#src/tasks/missions/repositories/mission-tasks/mission-task-repository.ts';
import { StoredMissionCheckouts } from '#src/tasks/missions/services/mission-checkouts/mission-checkouts.ts';
import { StoredMissionObjectives } from '#src/tasks/missions/services/mission-objectives/mission-objectives.ts';
import {
  type MissionStart,
  StoredMissionStart,
} from '#src/tasks/missions/services/mission-start/mission-start.ts';
import {
  type PreparationStart,
  StoredPreparationStart,
} from '#src/tasks/missions/services/preparation-start/preparation-start.ts';
import {
  CheckedWorkRepositories,
  type WorkRepositories,
} from '#src/tasks/missions/services/work-repositories/work-repositories.ts';
import { ConnectedWorkspaceRepositories } from '#src/tasks/missions/services/workspace-repositories/workspace-repositories.ts';
import type { TasksModule } from '#src/tasks/module.ts';
import { DrizzlePreparationChatRepository } from '#src/tasks/repositories/preparation-chats/preparation-chat-repository.ts';
import type { TaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';
import { ReportedBenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import { StoredObjectiveLinks } from '#src/tasks/services/objective-links/objective-links.ts';
import { PrincipalOwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { AgentTaskRouting } from '#src/tasks/services/task-routing/task-routing.ts';
import type { BenchSlots } from '#src/tasks/slots/services/bench-slots/bench-slots.ts';

/**
 * What starts a mission, what starts a preparation chat, and the choice of repository both share
 * with readiness.
 */
export class DrizzleMissionStartsModule {
  readonly missions: MissionStart;
  readonly preparations: PreparationStart;
  readonly repositories: WorkRepositories;

  private constructor(props: {
    missions: MissionStart;
    preparations: PreparationStart;
    repositories: WorkRepositories;
  }) {
    this.missions = props.missions;
    this.preparations = props.preparations;
    this.repositories = props.repositories;
  }

  /** Wires both starts over `database`. Both route the agent alike. */
  static on(props: {
    database: Database;
    agentProfiles: Pick<
      AgentProfilesModule,
      'lookup' | 'githubGrants' | 'tokenSelection'
    >;
    tasks: Pick<TasksModule, 'queue'>;
    principals: ServicePrincipalRepository;
    states: BenchStateRepository;
    slots: BenchSlots;
    settings: TaskSettingsRepository;
    records: ObjectiveRecordReader;
    announcements: TaskAnnouncements;
  }): DrizzleMissionStartsModule {
    const { database, agentProfiles, principals, states } = props;
    const routing = new AgentTaskRouting({
      benches: new PrincipalOwnedTaskBenches({
        principals,
        settings: props.settings,
      }),
      agents: agentProfiles.lookup,
    });
    const holdings = new StoredMissionObjectives({ reader: props.records });
    const listed = new ConnectedWorkspaceRepositories({
      connections: new DrizzleConnectionRepository({ database }),
    });
    const repositories = new CheckedWorkRepositories({
      listed,
      grants: agentProfiles.githubGrants,
    });

    return new DrizzleMissionStartsModule({
      repositories,
      missions: new StoredMissionStart({
        objectives: new StoredObjectiveLinks({
          objectives: new DrizzleObjectiveLinkReader({ database }),
        }),
        holdings,
        checkouts: new StoredMissionCheckouts({ repositories, listed }),
        repositories,
        routing,
        capabilities: new ReportedBenchCapabilities({ principals, states }),
        tokenLoans: agentProfiles.tokenSelection,
        slots: props.slots,
        missions: new DrizzleMissionTaskRepository({ database }),
        announcements: props.announcements,
      }),
      preparations: new StoredPreparationStart({
        holdings,
        chats: new DrizzlePreparationChatRepository({ database }),
        repositories,
        routing,
        queue: props.tasks.queue,
      }),
    });
  }
}
