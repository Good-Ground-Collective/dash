import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import type { TaskMission } from '#src/tasks/contracts/task-mission.ts';
import type { NewMission } from '#src/tasks/missions/repositories/mission-tasks/mission-task-repository.ts';

/** Builds the missions the task tests start. */
export class MissionFixtures {
  static readonly ASKED: TaskMission = {
    objectiveId: 'I_epic',
    scopeKind: 'epic',
    scopeId: '12',
    settings: {
      trustedLogins: ['octocat'],
      baseBranch: 'main',
      ticketsInFlight: 1,
    },
  };

  /** Ada's mission for her desk bench, with `changes` laid over its task. */
  static newMission(changes: Partial<NewMission['task']> = {}): NewMission {
    return {
      thread: TaskFixtures.thread({
        ownerUserId: taskIds.ada,
        scopeKind: 'epic',
        scopeId: MissionFixtures.ASKED.objectiveId,
      }),
      task: {
        workspaceId: foundingWorkspaceId,
        parentTaskId: null,
        origin: 'new',
        ownerUserId: taskIds.ada,
        benchId: taskIds.deskBench,
        benchName: 'desk-bench',
        agentId: null,
        kind: 'chat',
        question: 'Run the mission.',
        repository: null,
        links: {},
        queuedAt: TaskFixtures.after(0),
        mission: MissionFixtures.ASKED,
        ...changes,
      },
      now: TaskFixtures.after(0),
    };
  }
}
