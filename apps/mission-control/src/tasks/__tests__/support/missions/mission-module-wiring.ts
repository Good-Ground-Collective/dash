import { InMemoryClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-tokens.ts';
import type { AgentGithubGrants } from '#src/agent-profiles/services/agent-github-grants/agent-github-grants.ts';
import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import { StoredClaudeTokenLabels } from '#src/agent-profiles/services/claude-token-labels/claude-token-labels.ts';
import type { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { InMemoryBenchConfigs } from '#src/benches/__tests__/support/in-memory-bench-configs.ts';
import type { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import { ObjectiveMissionRoutes } from '#src/missions/exposures/objective-mission-routes/objective-mission-routes.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import { InMemoryObjectiveLinks } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import type { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import type { InMemoryMissionObjectives } from '#src/tasks/__tests__/support/missions/in-memory-mission-objectives.ts';
import { InMemoryMissionTasks } from '#src/tasks/__tests__/support/missions/in-memory-mission-tasks.ts';
import { MissionReadinessRoutes } from '#src/tasks/missions/exposures/mission-readiness-routes/mission-readiness-routes.ts';
import { MissionRunControlRoutes } from '#src/tasks/missions/exposures/mission-run-control-routes/mission-run-control-routes.ts';
import { MissionStartRoutes } from '#src/tasks/missions/exposures/mission-start-routes/mission-start-routes.ts';
import { PreparationStartRoutes } from '#src/tasks/missions/exposures/preparation-start-routes/preparation-start-routes.ts';
import { InMemoryJiraPeople } from '#src/tasks/__tests__/support/jira-runs/in-memory-jira-people.ts';
import { StoredJiraStarterNotes } from '#src/tasks/missions/services/jira-starter-notes/jira-starter-notes.ts';
import { StoredMissionChats } from '#src/tasks/missions/services/mission-chats/mission-chats.ts';
import { StoredMissionCheckouts } from '#src/tasks/missions/starts/services/mission-checkouts/mission-checkouts.ts';
import { MacHostCheck } from '#src/tasks/missions/services/mission-readiness-checks/host-check.ts';
import { CheckedMissionReadiness } from '#src/tasks/missions/services/mission-readiness/mission-readiness.ts';
import { StoredMissionRunControls } from '#src/tasks/missions/services/mission-run-controls/mission-run-controls.ts';
import { StoredMissionStart } from '#src/tasks/missions/starts/services/mission-start/mission-start.ts';
import { StoredPreparationStart } from '#src/tasks/missions/starts/services/preparation-start/preparation-start.ts';
import {
  CheckedWorkRepositories,
  type WorkRepositories,
} from '#src/tasks/missions/services/work-repositories/work-repositories.ts';
import {
  ConnectedWorkspaceRepositories,
  type WorkspaceRepositories,
} from '#src/tasks/missions/services/workspace-repositories/workspace-repositories.ts';
import {
  type BenchCapabilities,
  ReportedBenchCapabilities,
} from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import { StoredObjectiveLinks } from '#src/tasks/services/objective-links/objective-links.ts';
import { PrincipalOwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { OwnerTaskBenchPicker } from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';
import type { TaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import type { TaskQueue } from '#src/tasks/services/task-queue/task-queue.ts';
import { AgentTaskRouting } from '#src/tasks/services/task-routing/task-routing.ts';
import { StoredBenchSlots } from '#src/tasks/slots/services/bench-slots/bench-slots.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/**
 * The mission start, preparation, control and readiness routes, and the objective's mission route with no
 * reported snapshot, over the in-memory task world, seeing the same owner, benches and agents as the
 * tasks module. Readiness runs the host check alone, over the holdings the start reads.
 */
export class MissionModuleWiring {
  static over(props: {
    accounts: ServiceAccountHarness;
    world: InMemoryTaskWorld;
    records: InMemoryBenchRecords;
    agents: AgentProfileLookup;
    changes: TaskChanges;
    holdings: InMemoryMissionObjectives;
    connections: Pick<ConnectionRepository, 'listOwned'>;
    grants: AgentGithubGrants;
    queue: TaskQueue;
  }): HttpModule {
    const { accounts, world } = props;
    const announcements = new ThreadedTaskAnnouncements({
      threads: world.threads,
      changes: props.changes,
    });
    const controls = MissionModuleWiring.controlsOver({
      ...props,
      announcements,
    });
    const capabilities = new ReportedBenchCapabilities({
      principals: accounts.repository,
      states: props.records,
    });
    const listed = new ConnectedWorkspaceRepositories(props);
    const repositories = new CheckedWorkRepositories({
      listed,
      grants: props.grants,
    });
    const routes = MissionModuleWiring.startsOver({
      ...props,
      announcements,
      capabilities,
      listed,
      repositories,
    });
    const served = [
      MissionModuleWiring.objectiveMissionOver(props),
      MissionModuleWiring.readinessOver({ ...props, capabilities }),
      routes,
      MissionModuleWiring.preparationsOver({ ...props, repositories }),
      controls,
    ];
    return {
      plugin: async (app) => {
        served.forEach((route) => route.register(app));
      },
    };
  }

  private static startsOver(props: {
    accounts: ServiceAccountHarness;
    world: InMemoryTaskWorld;
    agents: AgentProfileLookup;
    holdings: InMemoryMissionObjectives;
    announcements: ThreadedTaskAnnouncements;
    capabilities: BenchCapabilities;
    listed: WorkspaceRepositories;
    repositories: WorkRepositories;
  }): MissionStartRoutes {
    const { accounts, world, agents, listed, repositories } = props;
    const benches = new PrincipalOwnedTaskBenches({
      principals: accounts.repository,
      settings: world.settings,
    });
    return new MissionStartRoutes({
      identity: accounts.auth.identity,
      workspaces: accounts.workspaces,
      missions: new StoredMissionStart({
        objectives: new StoredObjectiveLinks({
          objectives: new InMemoryObjectiveLinks({
            visibleTo: () => foundingWorkspaceId,
          }),
        }),
        holdings: props.holdings,
        checkouts: new StoredMissionCheckouts({ repositories, listed }),
        repositories,
        routing: new AgentTaskRouting({ benches, agents }),
        capabilities: props.capabilities,
        tokenLoans: world.claudeTokens.selection,
        slots: new StoredBenchSlots({ repository: world.benchSlots }),
        missions: new InMemoryMissionTasks({ world }),
        announcements: props.announcements,
        starterNotes: MissionModuleWiring.starterNotes(),
      }),
    });
  }

  private static starterNotes(): StoredJiraStarterNotes {
    const people = new InMemoryJiraPeople();
    return new StoredJiraStarterNotes({ accounts: people, people });
  }

  private static preparationsOver(props: {
    accounts: ServiceAccountHarness;
    world: InMemoryTaskWorld;
    agents: AgentProfileLookup;
    holdings: InMemoryMissionObjectives;
    repositories: WorkRepositories;
    queue: TaskQueue;
  }): PreparationStartRoutes {
    const { accounts, world, agents } = props;
    const benches = new PrincipalOwnedTaskBenches({
      principals: accounts.repository,
      settings: world.settings,
    });
    return new PreparationStartRoutes({
      identity: accounts.auth.identity,
      workspaces: accounts.workspaces,
      preparations: new StoredPreparationStart({
        holdings: props.holdings,
        chats: world.preparationChats,
        repositories: props.repositories,
        routing: new AgentTaskRouting({ benches, agents }),
        queue: props.queue,
        starterNotes: MissionModuleWiring.starterNotes(),
      }),
    });
  }

  private static controlsOver(props: {
    accounts: ServiceAccountHarness;
    world: InMemoryTaskWorld;
    announcements: ThreadedTaskAnnouncements;
  }): MissionRunControlRoutes {
    const { accounts, world, announcements } = props;
    return new MissionRunControlRoutes({
      identity: accounts.auth.identity,
      workspaces: accounts.workspaces,
      controls: new StoredMissionRunControls({
        tasks: world.tasks,
        controls: world.missionRunControls,
        chatTasks: world.chatTasks,
        announcements,
        workspaces: accounts.workspaces,
      }),
    });
  }

  private static readinessOver(props: {
    accounts: ServiceAccountHarness;
    world: InMemoryTaskWorld;
    records: InMemoryBenchRecords;
    agents: AgentProfileLookup;
    holdings: InMemoryMissionObjectives;
    capabilities: BenchCapabilities;
  }): MissionReadinessRoutes {
    const { accounts, world, agents } = props;
    return new MissionReadinessRoutes({
      identity: accounts.auth.identity,
      workspaces: accounts.workspaces,
      readiness: new CheckedMissionReadiness({
        objectives: props.holdings,
        agents,
        checks: [
          new MacHostCheck({
            benches: new OwnerTaskBenchPicker({
              principals: accounts.repository,
              states: props.records,
              configs: new InMemoryBenchConfigs(),
              slots: new StoredBenchSlots({ repository: world.benchSlots }),
            }),
            principals: accounts.repository,
            settings: world.settings,
            capabilities: props.capabilities,
          }),
        ],
      }),
    });
  }

  private static objectiveMissionOver(props: {
    accounts: ServiceAccountHarness;
    world: InMemoryTaskWorld;
    agents: AgentProfileLookup;
  }): ObjectiveMissionRoutes {
    const { accounts, world, agents } = props;
    return new ObjectiveMissionRoutes({
      identity: accounts.auth.identity,
      workspaces: accounts.workspaces,
      missions: { latest: async () => null, latestKept: async () => null },
      chats: new StoredMissionChats({
        missions: new InMemoryMissionTasks({ world }),
        agents,
        tokens: new StoredClaudeTokenLabels({
          tokens: new InMemoryClaudeTokens(),
        }),
      }),
    });
  }
}
