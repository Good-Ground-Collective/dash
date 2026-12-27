import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { Task } from '#src/tasks/contracts/task.ts';
import { unheldTaskStates } from '#src/tasks/definitions/task-states/task-states.ts';
import type { MissionRunControls } from '#src/tasks/missions/services/mission-run-controls/mission-run-controls.ts';
import type { DepartedStarterTaskRepository } from '#src/tasks/repositories/departed-starter-tasks/departed-starter-task-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import type { Departure } from '#src/workspaces/services/membership-changes/membership-changes.ts';

const storedDepartedStarterStopPropsSchema = z.object({
  departed: z.custom<DepartedStarterTaskRepository>(),
  tasks: z.custom<Pick<TaskRepository, 'cancelQueued' | 'requestCancel'>>(),
  missions: z.custom<Pick<MissionRunControls, 'stopOpenMission'>>(),
  announcements: z.custom<TaskAnnouncements>(),
});

export interface DepartedStarterStop {
  /**
   * Ends the work of people who are no longer in its workspace, since their Claude tokens can't be
   * used there: a `queued` task or `resumable` chat is cancelled, a held one is asked to stop, and
   * a mission is stopped. Each records `credentials_revoked`, and a held one is marked too, so its
   * bench loses it even if it never hears. Their threads, messages and results stay. Looks at every workspace, or
   * only at `departure`, and answers how many ended at once. Each task is ended on its own: one that
   * can't be is logged and left for the next call, and the others are still ended. Safe to repeat.
   */
  stop(props: {
    now: Date;
    departure?: Departure | undefined;
  }): Promise<number>;
}

export class StoredDepartedStarterStop implements DepartedStarterStop {
  private readonly props: z.output<typeof storedDepartedStarterStopPropsSchema>;

  constructor(props: z.input<typeof storedDepartedStarterStopPropsSchema>) {
    this.props = storedDepartedStarterStopPropsSchema.parse(props);
  }

  async stop(props: {
    now: Date;
    departure?: Departure | undefined;
  }): Promise<number> {
    let ended = 0;
    for (const task of await this.props.departed.listOpen(props)) {
      ended += await this.end(task, props.now);
    }
    return ended;
  }

  private async end(task: Task, now: Date): Promise<number> {
    try {
      return task.mission === null
        ? await this.cancel(task, now)
        : await this.stopMission(task);
    } catch (error) {
      DBOS.logger.warn(
        `Could not stop task ${task.id} of a departed person: ${String(error)}`,
      );
      return 0;
    }
  }

  private async stopMission(mission: Task): Promise<number> {
    const stopped = await this.props.missions.stopOpenMission(mission, {
      revoked: true,
    });
    return stopped !== null && this.isUnheld(mission) ? 1 : 0;
  }

  /** Cancels as a person cancelling their own task does, so one claimed meanwhile is still asked to stop. */
  private async cancel(task: Task, now: Date): Promise<number> {
    const request = {
      workspaceId: task.workspaceId,
      taskId: task.id,
      now,
      revoked: true,
    };
    const cancelled = this.isUnheld(task)
      ? await this.props.tasks.cancelQueued(request)
      : null;
    if (cancelled !== null) {
      await this.props.announcements.announce({ task: cancelled, now });
      return 1;
    }

    await this.props.tasks.requestCancel(request);
    return 0;
  }

  private isUnheld(task: Task): boolean {
    return unheldTaskStates.some((state) => state === task.state);
  }
}
