import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskLeases } from '#src/tasks/__tests__/support/task-leases.ts';
import type {
  MissionRunControlRepository,
  OpenMission,
  ServedMissionRunControl,
} from '#src/tasks/repositories/tasks/mission-run-control-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const inMemoryMissionRunControlsPropsSchema = z.object({
  stored: z.custom<Map<string, Task>>((value) => value instanceof Map),
  benchWorkspaces: z
    .custom<Map<string, string>>((value) => value instanceof Map)
    .describe('The benches outside the founding workspace.'),
});

/**
 * The mission controls of the stored tasks in memory, with the same rules as the Postgres
 * repository.
 */
export class InMemoryMissionRunControls implements MissionRunControlRepository {
  private readonly stored: Map<string, Task>;
  private readonly benchWorkspaces: Map<string, string>;

  constructor(props: z.input<typeof inMemoryMissionRunControlsPropsSchema>) {
    const parsed = inMemoryMissionRunControlsPropsSchema.parse(props);
    this.stored = parsed.stored;
    this.benchWorkspaces = parsed.benchWorkspaces;
  }

  async openForObjective(props: {
    ownerUserId: string;
    objectiveId: string;
  }): Promise<Task | null> {
    const found = [...this.stored.values()].find(
      (task) =>
        task.ownerUserId === props.ownerUserId &&
        task.mission?.objectiveId === props.objectiveId &&
        InMemoryMissionRunControls.isOpen(task),
    );
    return found === undefined ? null : structuredClone(found);
  }

  async allOpen(): Promise<OpenMission[]> {
    return [...this.stored.values()]
      .filter(
        (task) =>
          task.mission !== null && InMemoryMissionRunControls.isOpen(task),
      )
      .sort((left, right) => left.queuedAt.getTime() - right.queuedAt.getTime())
      .map((task) => ({
        task: structuredClone(task),
        workspaceId:
          task.benchId === null
            ? null
            : (this.benchWorkspaces.get(task.benchId) ?? foundingWorkspaceId),
      }));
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
  }): Promise<ServedMissionRunControl | null> {
    let control: ServedMissionRunControl['control'] | null = null;
    const task = await this.write(props.taskId, (found) => {
      if (found.claimId !== props.claimId) {
        return false;
      }
      control = InMemoryMissionRunControls.tell(found, props.now);
      return control !== null;
    });
    return task === null || control === null ? null : { control, task };
  }

  private write(taskId: string, change: (task: Task) => boolean): Task | null {
    const task = this.stored.get(taskId);
    if (task === undefined || !InMemoryMissionRunControls.isOpen(task)) {
      return null;
    }
    return change(task) ? structuredClone(task) : null;
  }

  /** Marks the control the bench has not heard as told on `task`, and answers it. */
  private static tell(
    task: Task,
    now: Date,
  ): ServedMissionRunControl['control'] | null {
    if (task.stopRequestedAt !== null) {
      const unheard = task.stopServedAt === null;
      task.stopServedAt ??= now;
      return unheard ? 'stop' : null;
    }

    if (task.pauseRequestedAt !== null) {
      task.pausedAt ??= now;
      task.pauseRequestedAt = null;
      return 'pause';
    }

    if (task.resumeRequestedAt !== null) {
      task.pausedAt = null;
      task.resumeRequestedAt = null;
      return 'resume';
    }
    return null;
  }

  private static isOpen(task: Task): boolean {
    return openTaskStates.some((state) => state === task.state);
  }
}
