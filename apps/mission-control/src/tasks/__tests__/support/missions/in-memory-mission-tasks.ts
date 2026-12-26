import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import { TaskOwnershipError } from '#src/tasks/errors.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import type { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import type {
  MissionTaskRepository,
  MissionTaskStart,
  NewMission,
} from '#src/tasks/missions/repositories/mission-tasks/mission-task-repository.ts';

const inMemoryMissionTasksPropsSchema = z.object({
  world:
    z.custom<
      Pick<
        InMemoryTaskWorld,
        'threads' | 'tasks' | 'missionRunControls' | 'benchWorkspaceOf'
      >
    >(),
});

/**
 * Missions over the in-memory tasks. A start keeps one unended mission per owner and objective
 * across workspaces; the latest mission is the unended one, the reader's own first, else the one that ended last, ties
 * going to the later queued.
 */
export class InMemoryMissionTasks implements MissionTaskRepository {
  private readonly world: Pick<
    InMemoryTaskWorld,
    'threads' | 'tasks' | 'missionRunControls' | 'benchWorkspaceOf'
  >;

  constructor(props: z.input<typeof inMemoryMissionTasksPropsSchema>) {
    this.world = inMemoryMissionTasksPropsSchema.parse(props).world;
  }

  async start(mission: NewMission): Promise<MissionTaskStart> {
    const { threads, tasks, missionRunControls } = this.world;
    const { ownerUserId, workspaceId, benchId } = mission.task;
    if (
      benchId !== null &&
      this.world.benchWorkspaceOf(benchId) !== workspaceId
    ) {
      throw new TaskOwnershipError({ subject: 'bench' });
    }

    const open = await missionRunControls.openForObjective({
      ownerUserId,
      objectiveId: mission.task.mission.objectiveId,
    });
    if (open !== null) {
      return {
        kind: 'already_running',
        threadId: open.threadId,
        taskId: open.id,
      };
    }

    const thread = await threads.insert(mission);
    const task = await tasks.insert({ ...mission.task, threadId: thread.id });
    return { kind: 'started', thread, task };
  }

  async latestForObjective(props: {
    workspaceId: string;
    readerUserId: string;
    objectiveId: string;
  }): Promise<Task | null> {
    const { threads, tasks } = this.world;
    const missions: Task[] = [];
    for (const thread of await threads.list(props)) {
      missions.push(
        ...(await tasks.listForThread(thread.id)).filter(
          (task) => task.mission?.objectiveId === props.objectiveId,
        ),
      );
    }
    return (
      missions.sort((a, b) => this.latestFirst(a, b, props.readerUserId))[0] ??
      null
    );
  }

  private latestFirst(a: Task, b: Task, readerUserId: string): number {
    const ownOpen = (task: Task): number =>
      Number(this.isOpen(task) && task.ownerUserId === readerUserId);
    const endedAt = (task: Task): number =>
      task.endedAt?.getTime() ?? Number.MIN_SAFE_INTEGER;
    return (
      Number(this.isOpen(b)) - Number(this.isOpen(a)) ||
      ownOpen(b) - ownOpen(a) ||
      endedAt(b) - endedAt(a) ||
      b.queuedAt.getTime() - a.queuedAt.getTime()
    );
  }

  private isOpen(task: Task): boolean {
    return openTaskStates.some((state) => state === task.state);
  }
}
