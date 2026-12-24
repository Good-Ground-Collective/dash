import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import type { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import type {
  MissionTaskRepository,
  MissionTaskStart,
  NewMission,
} from '#src/tasks/missions/repositories/mission-tasks/mission-task-repository.ts';

const inMemoryMissionTasksPropsSchema = z.object({
  world: z.custom<Pick<InMemoryTaskWorld, 'threads' | 'tasks'>>(),
});

/**
 * Missions over the in-memory tasks. A start keeps one unended mission per owner and objective; the
 * latest mission is the unended one, else the one that ended last, ties going to the later queued.
 */
export class InMemoryMissionTasks implements MissionTaskRepository {
  private readonly world: Pick<InMemoryTaskWorld, 'threads' | 'tasks'>;

  constructor(props: z.input<typeof inMemoryMissionTasksPropsSchema>) {
    this.world = inMemoryMissionTasksPropsSchema.parse(props).world;
  }

  async start(mission: NewMission): Promise<MissionTaskStart> {
    const { threads, tasks } = this.world;
    const { ownerUserId, mission: asked } = mission.task;
    for (const thread of await threads.list(ownerUserId)) {
      const open = (await tasks.listForThread(thread.id)).find(
        (task) =>
          task.mission?.objectiveId === asked.objectiveId && this.isOpen(task),
      );
      if (open !== undefined) {
        return {
          kind: 'already_running',
          threadId: thread.id,
          taskId: open.id,
        };
      }
    }

    const thread = await threads.insert(mission);
    const task = await tasks.insert({ ...mission.task, threadId: thread.id });
    return { kind: 'started', thread, task };
  }

  async latestForObjective(props: {
    ownerUserId: string;
    objectiveId: string;
  }): Promise<Task | null> {
    const { threads, tasks } = this.world;
    const missions: Task[] = [];
    for (const thread of await threads.list(props.ownerUserId)) {
      missions.push(
        ...(await tasks.listForThread(thread.id)).filter(
          (task) => task.mission?.objectiveId === props.objectiveId,
        ),
      );
    }
    return missions.sort((a, b) => this.latestFirst(a, b))[0] ?? null;
  }

  private latestFirst(a: Task, b: Task): number {
    const endedAt = (task: Task): number =>
      task.endedAt?.getTime() ?? Number.MIN_SAFE_INTEGER;
    return (
      Number(this.isOpen(b)) - Number(this.isOpen(a)) ||
      endedAt(b) - endedAt(a) ||
      b.queuedAt.getTime() - a.queuedAt.getTime()
    );
  }

  private isOpen(task: Task): boolean {
    return openTaskStates.some((state) => state === task.state);
  }
}
