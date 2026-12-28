import { z } from 'zod';

import type { MissionStartHarness } from '#src/tasks/__tests__/support/missions/mission-start-harness.ts';
import type { TasksHttpAnswer } from '#src/tasks/__tests__/support/tasks-harness.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import { startedMissionSchema } from '#src/tasks/missions/contracts/mission-start-routes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const colleaguePropsSchema = z.object({
  missions: z.custom<MissionStartHarness>(),
});

/** What Grace does to the work Ada started, and what is stored of it. */
export class Colleague {
  private readonly missions: MissionStartHarness;

  constructor(props: z.input<typeof colleaguePropsSchema>) {
    this.missions = colleaguePropsSchema.parse(props).missions;
  }

  /** Posts as Grace, or as whoever `cookie` names. */
  post(
    url: string,
    payload: Record<string, string> = {},
    cookie = this.missions.harness.otherCookie,
  ): Promise<TasksHttpAnswer> {
    return this.missions.harness.request({
      method: 'POST',
      url,
      payload,
      cookie,
    });
  }

  get(
    url: string,
    cookie = this.missions.harness.otherCookie,
  ): Promise<TasksHttpAnswer> {
    return this.missions.harness.request({ method: 'GET', url, cookie });
  }

  /** Ada starts a mission and answers its task's id. */
  async adasMission(): Promise<string> {
    const answer = await this.missions.begin();
    return startedMissionSchema.parse(answer.body).taskId;
  }

  async stored(taskId: string): Promise<Task> {
    const task = await this.missions.harness.storedTask(taskId);
    if (task === null) {
      throw new TypeError(`No task ${taskId} is stored.`);
    }
    return task;
  }

  async latestOf(threadId: string): Promise<Task | undefined> {
    const { world } = this.missions.harness;
    return (
      await world.tasks.listForThread({
        workspaceId: foundingWorkspaceId,
        threadId,
      })
    ).at(-1);
  }

  /** Takes the person out of the founding workspace. */
  remove(userId: string): void {
    this.missions.harness.accounts.workspaces.removeMember({
      userId,
      workspaceId: foundingWorkspaceId,
    });
  }
}
