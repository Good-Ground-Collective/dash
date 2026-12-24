import { z } from 'zod';

import type {
  MissionTaskStops,
  StoppedMissionTask,
} from '#src/missions/contracts/mission-stop.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskNotFoundError } from '#src/tasks/errors.ts';
import {
  MissionTaskEndedError,
  TaskNotMissionError,
} from '#src/tasks/missions/errors.ts';
import type { MissionRunControlRepository } from '#src/tasks/repositories/tasks/mission-run-control-repository.ts';
import type { ChatTaskRepository } from '#src/tasks/repositories/tasks/chat-task-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';

const storedMissionRunControlsPropsSchema = z.object({
  tasks: z.custom<Pick<TaskRepository, 'find' | 'cancelQueued'>>(),
  controls: z.custom<Omit<MissionRunControlRepository, 'take' | 'allOpen'>>(),
  chatTasks: z.custom<Pick<ChatTaskRepository, 'resume'>>(),
  announcements: z.custom<TaskAnnouncements>(),
});

/** The owner's mission task named in a control. */
export interface MissionTaskRequest {
  ownerUserId: string;
  taskId: string;
}

/**
 * The owner's pause, resume and stop of a mission. Each rejects with `TaskNotFoundError` for a task
 * that is not the person's, with `TaskNotMissionError` for one that runs no mission, and with
 * `MissionTaskEndedError` for one that ended.
 */
export interface MissionRunControls extends MissionTaskStops {
  /**
   * Pauses the mission: at once when no bench holds it, else when its bench next hears. On a
   * mission already asked to stop it records nothing, and does not reject.
   */
  pause(request: MissionTaskRequest): Promise<void>;
  /**
   * Resumes the mission, and queues a `resumable` one again. On a mission already asked to stop it
   * records nothing, and does not reject.
   */
  resume(request: MissionTaskRequest): Promise<void>;
  /** Cancels a mission no bench holds, and asks the bench of a held one to stop it. */
  stop(request: MissionTaskRequest): Promise<void>;
}

export class StoredMissionRunControls implements MissionRunControls {
  private readonly props: z.output<typeof storedMissionRunControlsPropsSchema>;

  constructor(props: z.input<typeof storedMissionRunControlsPropsSchema>) {
    this.props = storedMissionRunControlsPropsSchema.parse(props);
  }

  async pause(request: MissionTaskRequest): Promise<void> {
    const before = await this.openMission(request);
    const now = new Date();
    const paused = await this.props.controls.pause({ taskId: before.id, now });
    if (paused === null) {
      await this.openMission(request);
      return;
    }
    await this.announceChange({ before, after: paused, now });
  }

  async resume(request: MissionTaskRequest): Promise<void> {
    const before = await this.openMission(request);
    const now = new Date();
    const resumed = await this.props.controls.resume({
      taskId: before.id,
      now,
    });
    if (resumed === null) {
      await this.openMission(request);
      return;
    }

    const queued =
      resumed.state === 'resumable'
        ? await this.props.chatTasks.resume(request)
        : null;
    await this.announceChange({ before, after: queued ?? resumed, now });
  }

  async stop(request: MissionTaskRequest): Promise<void> {
    const mission = await this.openMission(request);
    if ((await this.stopOpenMission(mission)) === null) {
      throw new MissionTaskEndedError({ taskId: request.taskId });
    }
  }

  async stopForObjective(props: {
    userId: string;
    objectiveId: string;
  }): Promise<StoppedMissionTask | null> {
    const mission = await this.props.controls.openForObjective({
      ownerUserId: props.userId,
      objectiveId: props.objectiveId,
    });
    return mission === null ? null : this.stopOpenMission(mission);
  }

  /**
   * Records the request first, then cancels the mission if no bench holds it, so one claimed in
   * between is still told to stop. `null` when the mission ended meanwhile.
   */
  private async stopOpenMission(
    before: Task,
  ): Promise<StoppedMissionTask | null> {
    const now = new Date();
    const requested = await this.props.controls.requestStop({
      taskId: before.id,
      now,
    });
    if (requested === null || requested.stopRequestedAt === null) {
      return null;
    }

    const cancelled = await this.props.tasks.cancelQueued({
      ownerUserId: before.ownerUserId,
      taskId: before.id,
      now,
    });
    await this.announceChange({ before, after: cancelled ?? requested, now });
    return { taskId: before.id, requestedAt: requested.stopRequestedAt };
  }

  private async openMission(request: MissionTaskRequest): Promise<Task> {
    const { ownerUserId, taskId } = request;
    const task = await this.props.tasks.find(ownerUserId, taskId);
    if (task === null) {
      throw new TaskNotFoundError({ taskId });
    }
    if (task.mission === null) {
      throw new TaskNotMissionError({ taskId });
    }
    if (!openTaskStates.some((state) => state === task.state)) {
      throw new MissionTaskEndedError({ taskId });
    }
    return task;
  }

  private async announceChange(props: {
    before: Task;
    after: Task;
    now: Date;
  }): Promise<void> {
    const { before, after, now } = props;
    const changed =
      before.state !== after.state ||
      (
        [
          'pauseRequestedAt',
          'pausedAt',
          'resumeRequestedAt',
          'stopRequestedAt',
        ] as const
      ).some((field) => before[field]?.getTime() !== after[field]?.getTime());
    if (changed) {
      await this.props.announcements.announce({ task: after, now });
    }
  }
}
