import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskLeases } from '#src/tasks/__tests__/support/task-leases.ts';
import type {
  MissionRunControlRepository,
  MissionControlProps,
  ServedMissionRunControl,
} from '#src/tasks/repositories/tasks/mission-run-control-repository.ts';

const inMemoryMissionRunControlsPropsSchema = z.object({
  stored: z.custom<Map<string, Task>>((value) => value instanceof Map),
});

/**
 * The mission controls of the stored tasks in memory, with the same rules as the Postgres
 * repository.
 */
export class InMemoryMissionRunControls implements MissionRunControlRepository {
  private readonly stored: Map<string, Task>;

  constructor(props: z.input<typeof inMemoryMissionRunControlsPropsSchema>) {
    this.stored = inMemoryMissionRunControlsPropsSchema.parse(props).stored;
  }

  async openForObjective(props: {
    workspaceId: string;
    objectiveId: string;
  }): Promise<Task | null> {
    const [found] = this.openOn(props.objectiveId).filter(
      (task) => task.workspaceId === props.workspaceId,
    );
    return found === undefined ? null : structuredClone(found);
  }

  async openStartedByForObjective(props: {
    ownerUserId: string;
    objectiveId: string;
  }): Promise<Task | null> {
    const [found] = this.openOn(props.objectiveId)
      .filter((task) => task.ownerUserId === props.ownerUserId)
      .toSorted(
        (left, right) =>
          right.queuedAt.getTime() - left.queuedAt.getTime() ||
          left.id.localeCompare(right.id),
      );
    return found === undefined ? null : structuredClone(found);
  }

  async allOpen(): Promise<Task[]> {
    return [...this.stored.values()]
      .filter(
        (task) =>
          task.mission !== null && InMemoryMissionRunControls.isOpen(task),
      )
      .sort((left, right) => left.queuedAt.getTime() - right.queuedAt.getTime())
      .map((task) => structuredClone(task));
  }

  async pause(props: MissionControlProps): Promise<Task | null> {
    return this.writeInWorkspace(props, (task) => {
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

  async resume(props: MissionControlProps): Promise<Task | null> {
    return this.writeInWorkspace(props, (task) => {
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

  async requestStop(props: MissionControlProps): Promise<Task | null> {
    return this.writeInWorkspace(props, (task) => {
      task.stopRequestedAt ??= props.now;
      task.pauseRequestedAt = null;
      task.resumeRequestedAt = null;
      if (props.revoked) {
        TaskLeases.recordRevocation(task, props.now);
      }
      return true;
    });
  }

  async take(props: {
    workspaceId: string;
    taskId: string;
    claimId: string;
    now: Date;
  }): Promise<ServedMissionRunControl | null> {
    let control: ServedMissionRunControl['control'] | null = null;
    const task = await this.write(props.taskId, (found) => {
      if (
        found.workspaceId !== props.workspaceId ||
        found.claimId !== props.claimId
      ) {
        return false;
      }
      control = InMemoryMissionRunControls.tell(found, props.now);
      return control !== null;
    });
    return task === null || control === null ? null : { control, task };
  }

  private openOn(objectiveId: string): Task[] {
    return [...this.stored.values()].filter(
      (task) =>
        task.mission?.objectiveId === objectiveId &&
        InMemoryMissionRunControls.isOpen(task),
    );
  }

  private writeInWorkspace(
    props: MissionControlProps,
    change: (task: Task) => boolean,
  ): Task | null {
    return this.stored.get(props.taskId)?.workspaceId === props.workspaceId
      ? this.write(props.taskId, change)
      : null;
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
