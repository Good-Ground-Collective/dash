import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { AgentProfilesModule } from '#src/agent-profiles/module.ts';
import type { AgentGithubGrants } from '#src/agent-profiles/services/agent-github-grants/agent-github-grants.ts';
import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type { ClaudeTokenSelection } from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import {
  DrizzleServicePrincipalRepository,
  type ServicePrincipalRepository,
} from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import { DrizzleBenchConfigRepository } from '#src/benches/repositories/bench-configs/bench-config-repository.ts';
import {
  type BenchStateRepository,
  DrizzleBenchStateRepository,
} from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import { DrizzleConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import type { MissionChats } from '#src/missions/contracts/mission-chat.ts';
import type { MissionTaskStops } from '#src/missions/contracts/mission-stop.ts';
import type { ObjectivesModule } from '#src/objectives/module.ts';
import { DrizzleObjectiveLinkReader } from '#src/objectives/repositories/objective-records/objective-link-reader.ts';
import {
  DrizzleObjectiveRecordReader,
  type ObjectiveRecordReader,
} from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import type { ObjectiveDependencyCycles } from '#src/objectives/services/objective-dependency-cycles/objective-dependency-cycles.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { MissionRunControlRoutes } from '#src/tasks/missions/exposures/mission-run-control-routes/mission-run-control-routes.ts';
import { MissionReadinessRoutes } from '#src/tasks/missions/exposures/mission-readiness-routes/mission-readiness-routes.ts';
import { MissionStartRoutes } from '#src/tasks/missions/exposures/mission-start-routes/mission-start-routes.ts';
import { PreparationStartRoutes } from '#src/tasks/missions/exposures/preparation-start-routes/preparation-start-routes.ts';
import { DrizzleMissionTaskRepository } from '#src/tasks/missions/repositories/mission-tasks/mission-task-repository.ts';
import {
  type MissionRunControls,
  StoredMissionRunControls,
} from '#src/tasks/missions/services/mission-run-controls/mission-run-controls.ts';
import { StoredMissionChats } from '#src/tasks/missions/services/mission-chats/mission-chats.ts';
import {
  type MissionDoneSweep,
  StoredMissionDoneSweep,
} from '#src/tasks/missions/services/mission-done-sweep/mission-done-sweep.ts';
import { DbosMissionDoneSweepWorkflows } from '#src/tasks/missions/services/mission-done-sweep-workflows/mission-done-sweep-workflows.ts';
import { StoredMissionObjectives } from '#src/tasks/missions/services/mission-objectives/mission-objectives.ts';
import { AgentBenchCheck } from '#src/tasks/missions/services/mission-readiness-checks/bench-check.ts';
import { TicketBreakdownCheck } from '#src/tasks/missions/services/mission-readiness-checks/breakdown-check.ts';
import { LentClaudeCheck } from '#src/tasks/missions/services/mission-readiness-checks/claude-check.ts';
import { AgentGithubCheck } from '#src/tasks/missions/services/mission-readiness-checks/github-check.ts';
import { MacHostCheck } from '#src/tasks/missions/services/mission-readiness-checks/host-check.ts';
import { CheckedMissionReadiness } from '#src/tasks/missions/services/mission-readiness/mission-readiness.ts';
import {
  type MissionStart,
  StoredMissionStart,
} from '#src/tasks/missions/services/mission-start/mission-start.ts';
import {
  type PreparationStart,
  StoredPreparationStart,
} from '#src/tasks/missions/services/preparation-start/preparation-start.ts';
import type { TasksModule } from '#src/tasks/module.ts';
import { DrizzlePreparationChatRepository } from '#src/tasks/repositories/preparation-chats/preparation-chat-repository.ts';
import { DrizzleResearchThreadRepository } from '#src/tasks/repositories/research-threads/research-thread-repository.ts';
import {
  DrizzleTaskSettingsRepository,
  type TaskSettingsRepository,
} from '#src/tasks/repositories/task-settings/task-settings-repository.ts';
import { DrizzleMissionRunControlRepository } from '#src/tasks/repositories/tasks/mission-run-control-repository.ts';
import { DrizzleChatTaskRepository } from '#src/tasks/repositories/tasks/chat-task-repository.ts';
import { DrizzleTaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import { ReportedBenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import { StoredObjectiveLinks } from '#src/tasks/services/objective-links/objective-links.ts';
import { PrincipalOwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import {
  type TaskAnnouncements,
  ThreadedTaskAnnouncements,
} from '#src/tasks/services/task-announcements/task-announcements.ts';
import {
  OwnerTaskBenchPicker,
  type TaskBenchPicker,
} from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';
import {
  AgentTaskRouting,
  type TaskRouting,
} from '#src/tasks/services/task-routing/task-routing.ts';
import { DrizzleBenchSlotsModule } from '#src/tasks/slots/module.ts';
import type { BenchSlots } from '#src/tasks/slots/services/bench-slots/bench-slots.ts';
import type { WorkspacesModule } from '#src/workspaces/module.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const taskMissionsModulePropsSchema = z.object({
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  objectives: z.custom<Pick<ObjectiveRecordReader, 'recordsFor'>>(),
  cycles: z.custom<Pick<ObjectiveDependencyCycles, 'findIn'>>(),
  agents: z.custom<Pick<AgentProfileLookup, 'forWorkspace'>>(),
  grants: z.custom<AgentGithubGrants>(),
  tokens: z.custom<Pick<ClaudeTokenSelection, 'standingFor'>>(),
  benches: z.custom<TaskBenchPicker>(),
  slots: z.custom<BenchSlots>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  states: z.custom<Pick<BenchStateRepository, 'find'>>(),
  settings: z.custom<Pick<TaskSettingsRepository, 'get'>>(),
  missions: z.custom<MissionStart>(),
  preparations: z.custom<PreparationStart>(),
  controls: z.custom<MissionRunControls>(),
  doneSweep: z.custom<MissionDoneSweep>(),
  chats: z.custom<MissionChats>(),
});

/**
 * Missions a person runs as one of their agents. `GET /objectives/:id/mission/readiness` answers
 * whether one can start: the objective is broken down, the agent can push to its repositories, a
 * bench has room, work marked for the host has a Mac and a Claude token has headroom. It also says
 * whether a chat could prepare the objective.
 * `POST /objectives/:id/mission/prepare` starts that chat, or answers with the one already open.
 * `POST /objectives/:id/mission/start` starts one, and `POST /api/tasks/:taskId/pause`, `/resume`
 * and `/stop` control it. A mission whose objective is closed or done in its tracker is stopped.
 *
 * It sits under tasks because a mission a person starts is a chat task. `MissionsModule` in
 * `src/missions` is the other side of a mission's life: the reported status and the stop of a
 * running one, under `/objectives/:id/mission`.
 */
export class TaskMissionsModule implements HttpModule, WorkflowModule {
  readonly plugin: FastifyPluginAsyncZod;
  /** Stops an objective's mission task, for the objective's own stop route. */
  readonly stops: MissionTaskStops;
  /** Names an objective's mission chat, for the objective's own mission route. */
  readonly chats: MissionChats;
  private readonly workflows: DbosMissionDoneSweepWorkflows;

  constructor(input: z.input<typeof taskMissionsModulePropsSchema>) {
    const props = taskMissionsModulePropsSchema.parse(input);
    const capabilities = new ReportedBenchCapabilities(props);
    const routes = new MissionReadinessRoutes({
      identity: props.identity,
      workspaces: props.workspaces,
      readiness: new CheckedMissionReadiness({
        objectives: new StoredMissionObjectives({ reader: props.objectives }),
        agents: props.agents,
        checks: [
          new TicketBreakdownCheck(props),
          new AgentGithubCheck(props),
          new AgentBenchCheck(props),
          new MacHostCheck({ ...props, capabilities }),
          new LentClaudeCheck(props),
        ],
      }),
    });
    const starts = new MissionStartRoutes(props);
    const preparations = new PreparationStartRoutes(props);
    const controls = new MissionRunControlRoutes(props);
    this.stops = props.controls;
    this.workflows = new DbosMissionDoneSweepWorkflows({
      sweep: props.doneSweep,
    });
    this.chats = props.chats;
    this.plugin = async (app) => {
      routes.register(app);
      starts.register(app);
      preparations.register(app);
      controls.register(app);
    };
  }

  registerWorkflows(): void {
    this.workflows.registerWorkflows();
  }

  async activate(): Promise<void> {
    await this.workflows.activate();
  }

  /**
   * Wires the module from what the composition root already holds. Objectives, benches and
   * connections are read from `database`. `tasks.changes` hears of a started or controlled mission
   * like any other task, and `tasks.queue` starts preparation chats.
   */
  static on(props: {
    database: Database;
    auth: { identity: Pick<Identity, 'session'> };
    workspaces: Pick<WorkspacesModule, 'workspaces'>;
    agentProfiles: Pick<
      AgentProfilesModule,
      'lookup' | 'githubGrants' | 'tokenSelection' | 'claudeTokenLabels'
    >;
    objectives: Pick<ObjectivesModule, 'dependencyCycles'>;
    tasks: Pick<TasksModule, 'changes' | 'queue'>;
  }): TaskMissionsModule {
    const { database, agentProfiles } = props;
    const principals = new DrizzleServicePrincipalRepository({ database });
    const states = new DrizzleBenchStateRepository({ database });
    const { slots } = DrizzleBenchSlotsModule.on({ database });
    const settings = new DrizzleTaskSettingsRepository({ database });
    const announcements = new ThreadedTaskAnnouncements({
      threads: new DrizzleResearchThreadRepository({ database }),
      changes: props.tasks.changes,
    });
    const objectives = new DrizzleObjectiveRecordReader({ database });
    return new TaskMissionsModule({
      identity: props.auth.identity,
      workspaces: props.workspaces.workspaces,
      objectives,
      cycles: props.objectives.dependencyCycles,
      agents: agentProfiles.lookup,
      grants: agentProfiles.githubGrants,
      tokens: agentProfiles.tokenSelection,
      benches: new OwnerTaskBenchPicker({
        principals,
        states,
        configs: new DrizzleBenchConfigRepository({ database }),
        slots,
      }),
      slots,
      principals,
      states,
      settings,
      ...TaskMissionsModule.startServices({
        ...props,
        principals,
        states,
        slots,
        settings,
        records: objectives,
        announcements,
      }),
      chats: new StoredMissionChats({
        missions: new DrizzleMissionTaskRepository({ database }),
        agents: agentProfiles.lookup,
        tokens: agentProfiles.claudeTokenLabels,
      }),
      ...TaskMissionsModule.runControl({
        ...props,
        objectives,
        announcements,
      }),
    });
  }

  /** The controls over a mission, and the sweep that stops the finished ones. */
  private static runControl(props: {
    database: Database;
    agentProfiles: Pick<AgentProfilesModule, 'tokenSelection'>;
    objectives: ObjectiveRecordReader;
    announcements: TaskAnnouncements;
    workspaces: Pick<WorkspacesModule, 'workspaces'>;
  }) {
    const { database, announcements } = props;
    const missions = new DrizzleMissionRunControlRepository({ database });
    const controls = new StoredMissionRunControls({
      tasks: new DrizzleTaskRepository({
        database,
        claudeTokens: props.agentProfiles.tokenSelection,
      }),
      controls: missions,
      chatTasks: new DrizzleChatTaskRepository({ database }),
      announcements,
      workspaces: props.workspaces.workspaces,
    });
    return {
      controls,
      doneSweep: new StoredMissionDoneSweep({
        missions,
        objectives: props.objectives,
        stops: controls,
      }),
    };
  }

  /** What starts a mission, and what starts a preparation chat. Both route the agent alike. */
  private static startServices(
    props: Parameters<typeof TaskMissionsModule.on>[0] &
      Pick<
        z.output<typeof taskMissionsModulePropsSchema>,
        'slots' | 'settings'
      > & {
        principals: ServicePrincipalRepository;
        states: BenchStateRepository;
        records: ObjectiveRecordReader;
        announcements: TaskAnnouncements;
      },
  ) {
    const { database, agentProfiles, principals, settings } = props;
    const routing = new AgentTaskRouting({
      benches: new PrincipalOwnedTaskBenches({ principals, settings }),
      agents: agentProfiles.lookup,
    });
    return {
      missions: TaskMissionsModule.missionStart({ ...props, routing }),
      preparations: new StoredPreparationStart({
        holdings: new StoredMissionObjectives({ reader: props.records }),
        chats: new DrizzlePreparationChatRepository({ database }),
        connections: new DrizzleConnectionRepository({ database }),
        routing,
        grants: agentProfiles.githubGrants,
        queue: props.tasks.queue,
      }),
    };
  }

  private static missionStart(
    props: Parameters<typeof TaskMissionsModule.on>[0] &
      Pick<z.output<typeof taskMissionsModulePropsSchema>, 'slots'> & {
        routing: TaskRouting;
        principals: ServicePrincipalRepository;
        states: BenchStateRepository;
        announcements: TaskAnnouncements;
      },
  ): MissionStart {
    const { database, agentProfiles, principals, states, slots } = props;
    return new StoredMissionStart({
      objectives: new StoredObjectiveLinks({
        objectives: new DrizzleObjectiveLinkReader({ database }),
      }),
      holdings: new StoredMissionObjectives({
        reader: new DrizzleObjectiveRecordReader({ database }),
      }),
      routing: props.routing,
      capabilities: new ReportedBenchCapabilities({ principals, states }),
      tokenLoans: agentProfiles.tokenSelection,
      slots,
      missions: new DrizzleMissionTaskRepository({ database }),
      announcements: props.announcements,
    });
  }
}
