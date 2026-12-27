import { z } from 'zod';

import type {
  MissionTaskStops,
  StoppedMissionTask,
} from '#src/missions/contracts/mission-stop.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskRequester } from '#src/tasks/contracts/task-requester.ts';
import { openTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import { TaskNotFoundError } from '#src/tasks/errors.ts';
import {
  MissionTaskEndedError,
  TaskNotMissionError,
} from '#src/tasks/missions/errors.ts';
import type { MissionRunControlRepository } from '#src/tasks/repositories/tasks/mission-run-control-repository.ts';
import type { ChatTaskRepository } from '#src/tasks/repositories/tasks/chat-task-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import {
  RepositoryStoppableTaskLookup,
  type StoppableTaskLookup,
} from '#src/tasks/services/stoppable-task-lookup/stoppable-task-lookup.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import {
  type TaskStarterPresence,
  WorkspaceTaskStarterPresence,
} from '#src/tasks/services/task-starter-presence/task-starter-presence.ts';
import type { SignedInViewer } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const storedMissionRunControlsPropsSchema = z.object({
  tasks:
    z.custom<Pick<TaskRepository, 'find' | 'findStartedBy' | 'cancelQueued'>>(),
  controls: z.custom<Omit<MissionRunControlRepository, 'take' | 'allOpen'>>(),
  chatTasks: z.custom<Pick<ChatTaskRepository, 'resume'>>(),
  announcements: z.custom<TaskAnnouncements>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** A mission task named in a stop, by a person who needs no workspace to stop their own. */
export type MissionTaskRequest = SignedInViewer & { taskId: string };

/** A mission task named in a control by a person working in a workspace. */
export type MemberMissionTaskRequest = TaskRequester & { taskId: string };

/**
 * A member's pause, resume and stop of a mission. Each rejects with `TaskNotFoundError` for a task
 * the person can't reach: pause and resume take the tasks of their workspace, and stop those
 * `StoppableTaskLookup` gives them. Each rejects with `TaskNotMissionError` for a task that runs no
 * mission, and with `MissionTaskEndedError` for one that ended.
 */
export interface MissionRunControls extends MissionTaskStops {
  /**
   * Pauses the mission: at once when no bench holds it, else when its bench next hears. On a
   * mission already asked to stop it records nothing, and does not reject.
   */
  pause(request: MemberMissionTaskRequest): Promise<void>;
  /**
   * Resumes the mission, and queues a `resumable` one again. On a mission already asked to stop it
   * records nothing, and does not reject. Rejects with `TaskStarterLeftError` when someone else
   * resumes after the starter left.
   */
  resume(request: MemberMissionTaskRequest): Promise<void>;
  /** Cancels a mission no bench holds, and asks the bench of a held one to stop it. */
  stop(request: MissionTaskRequest): Promise<void>;
  /** Stops that very mission task, as `stop` does, recording `credentials_revoked` when `revoked`. `null` when it had ended. */
  stopOpenMission(
    mission: Task,
    options?: { revoked: boolean },
  ): Promise<StoppedMissionTask | null>;
}

export class StoredMissionRunControls implements MissionRunControls {
  private readonly props: z.output<typeof storedMissionRunControlsPropsSchema>;
  private readonly stoppable: StoppableTaskLookup;
  private readonly starter: TaskStarterPresence;

  constructor(props: z.input<typeof storedMissionRunControlsPropsSchema>) {
    this.props = storedMissionRunControlsPropsSchema.parse(props);
    this.stoppable = new RepositoryStoppableTaskLookup(this.props);
    this.starter = new WorkspaceTaskStarterPresence(this.props);
  }

  async pause(request: MemberMissionTaskRequest): Promise<void> {
    const before = await this.memberMission(request);
    const now = new Date();
    const paused = await this.props.controls.pause({
      workspaceId: before.workspaceId,
      taskId: before.id,
      now,
    });
    if (paused === null) {
      await this.memberMission(request);
      return;
    }
    await this.announceChange({ before, after: paused, now });
  }

  async resume(request: MemberMissionTaskRequest): Promise<void> {
    const before = await this.memberMission(request);
    await this.starter.require({
      starterUserId: before.ownerUserId,
      askingUserId: request.userId,
      workspaceId: before.workspaceId,
    });
    const now = new Date();
    const resumed = await this.props.controls.resume({
      workspaceId: before.workspaceId,
      taskId: before.id,
      now,
    });
    if (resumed === null) {
      await this.memberMission(request);
      return;
    }

    const queued =
      resumed.state === 'resumable'
        ? await this.props.chatTasks.resume({
            workspaceId: resumed.workspaceId,
            taskId: resumed.id,
          })
        : null;
    await this.announceChange({ before, after: queued ?? resumed, now });
  }

  async stop(request: MissionTaskRequest): Promise<void> {
    const mission = StoredMissionRunControls.openMission(
      await this.stoppable.find(request),
      request.taskId,
    );
    if ((await this.stopOpenMission(mission)) === null) {
      throw new MissionTaskEndedError({ taskId: request.taskId });
    }
  }

  async stopForObjective(props: {
    workspaceId: string;
    objectiveId: string;
  }): Promise<StoppedMissionTask | null> {
    const mission = await this.props.controls.openForObjective(props);
    return mission === null ? null : this.stopOpenMission(mission);
  }

  async stopOwnForObjective(props: {
    userId: string;
    objectiveId: string;
  }): Promise<StoppedMissionTask | null> {
    const mission = await this.props.controls.openStartedByForObjective({
      ownerUserId: props.userId,
      objectiveId: props.objectiveId,
    });
    return mission === null ? null : this.stopOpenMission(mission);
  }

  /**
   * Records the request first, then cancels the mission if no bench holds it, so one claimed in
   * between is still told to stop. `null` when the mission ended meanwhile.
   */
  async stopOpenMission(
    before: Task,
    options?: { revoked: boolean },
  ): Promise<StoppedMissionTask | null> {
    const now = new Date();
    const requested = await this.props.controls.requestStop({
      workspaceId: before.workspaceId,
      taskId: before.id,
      now,
      ...options,
    });
    if (requested === null || requested.stopRequestedAt === null) {
      return null;
    }

    const cancelled = await this.props.tasks.cancelQueued({
      workspaceId: before.workspaceId,
      taskId: before.id,
      now,
      ...options,
    });
    await this.announceChange({ before, after: cancelled ?? requested, now });
    return { taskId: before.id, requestedAt: requested.stopRequestedAt };
  }

  private async memberMission(
    request: MemberMissionTaskRequest,
  ): Promise<Task> {
    const task = await this.props.tasks.find(request);
    return StoredMissionRunControls.openMission(task, request.taskId);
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

  private static openMission(task: Task | null, taskId: string): Task {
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
}
