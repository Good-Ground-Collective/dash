import { redirect, type ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { HttpTasks, type TaskClient } from '#lib/api/tasks/http-tasks.ts';
import type {
  ThreadStatus,
  ThreadSummary,
} from '#lib/api/tasks/task-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { ReturnTo } from '#lib/auth/return-to.ts';
import {
  type AuthPageLoadEvent,
  shellDataSchema,
} from '#lib/server/auth-page-loader.ts';
import { TaskBenchChoicesReader } from '#lib/server/tasks/task-bench-choices-reader.ts';
import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';

export const tasksLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type TasksLoaderProps = z.input<typeof tasksLoaderPropsSchema>;

export type TasksPageEvent = AuthPageLoadEvent & Pick<ServerLoadEvent, 'url'>;

/** The person's threads of one status, or `failed` when Mission Control didn't send them. */
export type ThreadListState =
  { status: 'loaded'; threads: ThreadSummary[] } | { status: 'failed' };

export interface TasksPageData {
  /** Which threads the list shows: open ones, or the answered ones the Answered filter asks for. */
  showing: ThreadStatus;
  threads: ThreadListState;
  /** `null` when Mission Control didn't send the benches. */
  benches: TaskBenchChoices | null;
}

/** Reads what the Tasks page shows. A failed read never fails the page. */
export interface TasksLoader {
  /** `/tasks`, for a signed-in person. `?status=answered` lists the answered threads. */
  readonly load: (event: TasksPageEvent) => Promise<TasksPageData>;
}

export class MissionControlTasksLoader implements TasksLoader {
  private readonly apiBaseUrl: string;

  constructor(props: TasksLoaderProps) {
    this.apiBaseUrl = tasksLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  readonly load = async (event: TasksPageEvent): Promise<TasksPageData> => {
    const shell = shellDataSchema.parse(await event.parent());
    if (shell.viewer === null) {
      redirect(
        303,
        ReturnTo.signInFor(`${event.url.pathname}${event.url.search}`),
      );
    }

    const client = new HttpTasks({
      baseUrl: this.apiBaseUrl,
      fetch: event.fetch,
    });
    const showing: ThreadStatus =
      event.url.searchParams.get('status') === 'answered' ? 'answered' : 'open';
    const [threads, benches] = await Promise.all([
      this.threads({ client, showing }),
      TaskBenchChoicesReader.read(client),
    ]);
    return { showing, threads, benches };
  };

  private async threads(props: {
    client: TaskClient;
    showing: ThreadStatus;
  }): Promise<ThreadListState> {
    try {
      return {
        status: 'loaded',
        threads: await props.client.threads({ status: props.showing }),
      };
    } catch (error) {
      console.warn(
        `Mission Control did not send the task threads: ${String(error)}`,
      );
      return { status: 'failed' };
    }
  }
}
