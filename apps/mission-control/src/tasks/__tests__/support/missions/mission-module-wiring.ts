import { InMemoryClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-tokens.ts';
import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import { StoredClaudeTokenLabels } from '#src/agent-profiles/services/claude-token-labels/claude-token-labels.ts';
import type { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import type { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import { ObjectiveMissionRoutes } from '#src/missions/exposures/objective-mission-routes/objective-mission-routes.ts';
import { InMemoryObjectiveLinks } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import type { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import type { InMemoryMissionObjectives } from '#src/tasks/__tests__/support/missions/in-memory-mission-objectives.ts';
import { InMemoryMissionTasks } from '#src/tasks/__tests__/support/missions/in-memory-mission-tasks.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import { MissionRunControlRoutes } from '#src/tasks/missions/exposures/mission-run-control-routes/mission-run-control-routes.ts';
import { StoredMissionChats } from '#src/tasks/missions/services/mission-chats/mission-chats.ts';
import { StoredMissionRunControls } from '#src/tasks/missions/services/mission-run-controls/mission-run-controls.ts';
import { MissionStartRoutes } from '#src/tasks/missions/exposures/mission-start-routes/mission-start-routes.ts';
import { StoredMissionStart } from '#src/tasks/missions/services/mission-start/mission-start.ts';
import { ReportedBenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import { StoredObjectiveLinks } from '#src/tasks/services/objective-links/objective-links.ts';
import { PrincipalOwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import type { TaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import { AgentTaskRouting } from '#src/tasks/services/task-routing/task-routing.ts';
import { StoredBenchSlots } from '#src/tasks/slots/services/bench-slots/bench-slots.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/**
 * The mission start and control routes, and the objective's mission route with no reported
 * snapshot, over the in-memory task world, seeing the same owner, benches and agents as the tasks
 * module. The readiness routes have their own harness.
 */
export class MissionModuleWiring {
  static over(props: {
    accounts: ServiceAccountHarness;
    world: InMemoryTaskWorld;
    records: InMemoryBenchRecords;
    agents: AgentProfileLookup;
    changes: TaskChanges;
    holdings: InMemoryMissionObjectives;
  }): HttpModule {
    const { accounts, world, agents } = props;
    const benches = new PrincipalOwnedTaskBenches({
      principals: accounts.repository,
      settings: world.settings,
    });
    const announcements = new ThreadedTaskAnnouncements({
      threads: world.threads,
      changes: props.changes,
    });
    const controls = new MissionRunControlRoutes({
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
    const routes = new MissionStartRoutes({
      identity: accounts.auth.identity,
      workspaces: accounts.workspaces,
      missions: new StoredMissionStart({
        objectives: new StoredObjectiveLinks({
          objectives: new InMemoryObjectiveLinks({
            visibleTo: () => foundingWorkspaceId,
          }),
        }),
        holdings: props.holdings,
        routing: new AgentTaskRouting({ benches, agents }),
        capabilities: new ReportedBenchCapabilities({
          principals: accounts.repository,
          states: props.records,
        }),
        tokenLoans: world.claudeTokens.selection,
        slots: new StoredBenchSlots({ repository: world.benchSlots }),
        missions: new InMemoryMissionTasks({ world }),
        announcements,
      }),
    });
    const objectiveMission = MissionModuleWiring.objectiveMissionOver(props);
    return {
      plugin: async (app) => {
        objectiveMission.register(app);
        routes.register(app);
        controls.register(app);
      },
    };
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
