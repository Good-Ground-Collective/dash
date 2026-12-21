import { error, redirect, type ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { HttpTasks, type TaskClient } from '#lib/api/tasks/http-tasks.ts';
import type { ThreadDetail } from '#lib/api/tasks/task-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { ReturnTo } from '#lib/auth/return-to.ts';
import {
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';
import { TaskBenchChoicesReader } from '#lib/server/tasks/task-bench-choices-reader.ts';
import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';

const notYours = 'That research thread isn’t yours, or it’s gone.';

export const taskThreadLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type TaskThreadLoaderProps = z.input<typeof taskThreadLoaderPropsSchema>;

export type TaskThreadPageEvent = AuthPageLoadEvent &
  Pick<ServerLoadEvent, 'params' | 'url'>;

/** The thread with its tasks, or `failed` when Mission Control didn't send it. */
export type TaskThreadState =
  ({ status: 'loaded' } & ThreadDetail) | { status: 'failed' };

export interface TaskThreadPageData {
  thread: TaskThreadState;
  /** `null` when Mission Control didn't send the benches. They also say which are online, for “Waiting for” a bench. */
  benches: TaskBenchChoices | null;
}

/** Reads what a research thread's page shows. A failed read never fails the page. */
export interface TaskThreadLoader {
  /** `/tasks/[threadId]`, for a signed-in person. Answers 404 for a thread that isn't theirs. */
  readonly load: (event: TaskThreadPageEvent) => Promise<TaskThreadPageData>;
}

export class MissionControlTaskThreadLoader implements TaskThreadLoader {
  private readonly apiBaseUrl: string;

  constructor(props: TaskThreadLoaderProps) {
    this.apiBaseUrl = taskThreadLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly load = async (
    event: TaskThreadPageEvent,
  ): Promise<TaskThreadPageData> => {
    const shell = shellDataSchema.parse(await event.parent());
    if (shell.viewer === null) {
      redirect(
        303,
        ReturnTo.signInFor(`${event.url.pathname}${event.url.search}`),
      );
    }
    const threadId = event.params['id'];
    if (threadId === undefined) error(404, notYours);

    const client = new HttpTasks({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
    const [thread, benches] = await Promise.all([
      this.thread({ client, threadId }),
      TaskBenchChoicesReader.read(client),
    ]);
    return { thread, benches };
  };

  private async thread(props: {
    client: TaskClient;
    threadId: string;
  }): Promise<TaskThreadState> {
    try {
      return {
        status: 'loaded',
        ...(await props.client.thread({ threadId: props.threadId })),
      };
    } catch (failure) {
      if (failure instanceof MissionControlError && failure.status === 404) {
        error(404, notYours);
      }
      console.warn(
        `Mission Control did not send the thread ${props.threadId}: ${String(failure)}`,
      );
      return { status: 'failed' };
    }
  }
}
