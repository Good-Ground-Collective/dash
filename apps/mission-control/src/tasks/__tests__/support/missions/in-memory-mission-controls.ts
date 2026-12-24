import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskLeases } from '#src/tasks/__tests__/support/task-leases.ts';
import type {
  MissionControlRepository,
  ServedMissionControl,
} from '#src/tasks/repositories/tasks/mission-control-repository.ts';

const inMemoryMissionControlsPropsSchema = z.object({
  stored: z.custom<Map<string, Task>>((value) => value instanceof Map),
});

/**
 * The mission controls of the stored tasks in memory, with the same rules as the Postgres
 * repository.
 */
export class InMemoryMissionControls implements MissionControlRepository {
  private readonly stored: Map<string, Task>;

  constructor(props: z.input<typeof inMemoryMissionControlsPropsSchema>) {
    this.stored = inMemoryMissionControlsPropsSchema.parse(props).stored;
  }

  async openForObjective(props: {
    ownerUserId: string;
    objectiveId: string;
  }): Promise<Task | null> {
    const found = [...this.stored.values()].find(
      (task) =>
        task.ownerUserId === props.ownerUserId &&
        task.mission?.objectiveId === props.objectiveId &&
        InMemoryMissionControls.isOpen(task),
    );
    return found === undefined ? null : structuredClone(found);
  }

  async pause(props: { taskId: string; now: Date }): Promise<Task | null> {
    return this.write(props.taskId, (task) => {
      if (task.stopRequestedAt !== null) {
        return false;
      }
      if (!TaskLeases.isHeld(task)) {
        task.pausedAt ??= props.now;
        task.pauseRequestedAt = null;
      } else if (task.pausedAt === null) {
        task.pauseRequestedAt ??= props.now;
      }
      task.resumeRequestedAt = null;
      return true;
    });
  }

  async resume(props: { taskId: string; now: Date }): Promise<Task | null> {
    return this.write(props.taskId, (task) => {
      if (task.stopRequestedAt !== null) {
        return false;
      }
      task.pauseRequestedAt = null;
      if (!TaskLeases.isHeld(task)) {
        task.pausedAt = null;
      }
      task.resumeRequestedAt =
        task.pausedAt === null ? null : (task.resumeRequestedAt ?? props.now);
      return true;
    });
  }

  async requestStop(props: {
    taskId: string;
    now: Date;
  }): Promise<Task | null> {
    return this.write(props.taskId, (task) => {
      task.stopRequestedAt ??= props.now;
      task.pauseRequestedAt = null;
      task.resumeRequestedAt = null;
      return true;
    });
  }

  async take(props: {
    taskId: string;
    claimId: string;
    now: Date;
  }): Promise<ServedMissionControl | null> {
    let control: ServedMissionControl['control'] | null = null;
    const task = await this.write(props.taskId, (found) => {
      if (found.claimId !== props.claimId) {
        return false;
      }
      if (found.stopRequestedAt !== null) {
        control = found.stopServedAt === null ? 'stop' : null;
        found.stopServedAt ??= props.now;
      } else if (found.pauseRequestedAt !== null) {
        control = 'pause';
        found.pausedAt ??= props.now;
        found.pauseRequestedAt = null;
      } else if (found.resumeRequestedAt !== null) {
        control = 'resume';
        found.pausedAt = null;
        found.resumeRequestedAt = null;
      }
      return control !== null;
    });
    return task === null || control === null ? null : { control, task };
  }

  private write(taskId: string, change: (task: Task) => boolean): Task | null {
    const task = this.stored.get(taskId);
    if (task === undefined || !InMemoryMissionControls.isOpen(task)) {
      return null;
    }
    return change(task) ? structuredClone(task) : null;
  }

  private static isOpen(task: Task): boolean {
    return openTaskStates.some((state) => state === task.state);
  }
}
