import { type ServerLoadEvent } from '@sveltejs/kit';
import { z } from 'zod';
import { HttpTaskChat } from '#lib/api/tasks/http-task-chat.ts';
import { HttpTasks } from '#lib/api/tasks/http-tasks.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import {
  TaskChatReader,
  type TaskTranscriptState,
} from '#lib/server/tasks/task-chat-reader.ts';
import { TaskThreadDependencies } from '#lib/tasks/thread/task-thread-dependencies.ts';

export const taskTranscriptLoaderPropsSchema = z.object({
  apiBaseUrl: missionControlBaseUrlSchema,
});

export type TaskTranscriptLoaderProps = z.input<
  typeof taskTranscriptLoaderPropsSchema
>;

export type TaskTranscriptPageEvent = Pick<
  ServerLoadEvent,
  'params' | 'fetch' | 'depends'
>;

export interface TaskTranscriptPageData {
  /** The latest task's stored lines, `null` when that task is not a chat. */
  transcript: TaskTranscriptState | null;
}

/** Reads a research thread's chat transcript on its own, apart from the thread, so a state change on the page reads the thread again and leaves the transcript alone. */
export interface TaskTranscriptLoader {
  readonly load: (
    event: TaskTranscriptPageEvent,
  ) => Promise<TaskTranscriptPageData>;
}

export class MissionControlTaskTranscriptLoader implements TaskTranscriptLoader {
  private readonly apiBaseUrl: string;

  constructor(props: TaskTranscriptLoaderProps) {
    this.apiBaseUrl = taskTranscriptLoaderPropsSchema.parse(props).apiBaseUrl;
  }

  /** The thread page's own load answers a thread that is not theirs, and sends the signed-out away; this one only reads. */
  readonly load = async (
    event: TaskTranscriptPageEvent,
  ): Promise<TaskTranscriptPageData> => {
    event.depends(TaskThreadDependencies.TRANSCRIPT);
    const threadId = event.params['id'];
    if (threadId === undefined) return { transcript: null };
    const latest = await this.latestTaskId({ event, threadId });
    if (latest === null) return { transcript: null };
    return {
      transcript: await TaskChatReader.transcript({
        client: new HttpTaskChat({
          baseUrl: this.apiBaseUrl,
          fetch: event.fetch,
        }),
        taskId: latest,
      }),
    };
  };

  private async latestTaskId(props: {
    event: TaskTranscriptPageEvent;
    threadId: string;
  }): Promise<string | null> {
    try {
      const { tasks } = await new HttpTasks({
        baseUrl: this.apiBaseUrl,
        fetch: props.event.fetch,
      }).thread({ threadId: props.threadId });
      const latest = tasks.at(-1);
      return latest?.kind === 'chat' ? latest.id : null;
    } catch {
      return null;
    }
  }
}
