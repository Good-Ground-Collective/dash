import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type ChatTask,
  chatTaskSchema,
  type TranscriptEntry,
  transcriptEntrySchema,
  type TranscriptPage,
  transcriptPageSchema,
} from '#lib/api/tasks/task-chat-contracts.ts';

export const httpTaskChatPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z.number().int().positive().default(5000),
});

export type HttpTaskChatProps = z.input<typeof httpTaskChatPropsSchema>;

/** The most pages one read of a transcript follows. */
export const transcriptPagesMax = 50;

/** What the owner can read of a chat. */
export interface TaskChatReads {
  /** The chat task with the questions its agent waits on. Rejects with a `MissionControlError` for a task that is not theirs (404) or not a chat (409). */
  chat(props: { taskId: string }): Promise<ChatTask>;
  /** Every line numbered after `afterSeq`, in order, reading page after page. `0` reads the whole chat. */
  transcriptAfter(props: {
    taskId: string;
    afterSeq: number;
  }): Promise<TranscriptEntry[]>;
}

/** What the owner can do in a chat. */
export interface TaskChatWrites {
  /** Says something in the chat and answers the stored line. Mission Control queues it for the agent at once, or picks a resumable chat back up. Rejects with a `MissionControlError` when refused, or a network error when it can't be reached. */
  send(props: { taskId: string; text: string }): Promise<TranscriptEntry>;
}

/** Calls Mission Control's chat routes under `/api/tasks/:taskId` with credentials. */
export class HttpTaskChat implements TaskChatReads, TaskChatWrites {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpTaskChatProps) {
    const valid = httpTaskChatPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  chat(props: { taskId: string }): Promise<ChatTask> {
    return this.request({
      path: HttpTaskChat.pathOf(props.taskId),
      method: 'GET',
      schema: chatTaskSchema,
    });
  }

  async transcriptAfter(props: {
    taskId: string;
    afterSeq: number;
  }): Promise<TranscriptEntry[]> {
    const entries: TranscriptEntry[] = [];
    let afterSeq: number | null = props.afterSeq;
    for (let page = 0; afterSeq !== null && page < transcriptPagesMax; page++) {
      const read: TranscriptPage = await this.request({
        path: `${HttpTaskChat.pathOf(props.taskId)}/transcript?afterSeq=${afterSeq}`,
        method: 'GET',
        schema: transcriptPageSchema,
      });
      entries.push(...read.entries);
      afterSeq = read.nextAfterSeq;
    }
    return entries;
  }

  send(props: { taskId: string; text: string }): Promise<TranscriptEntry> {
    return this.request({
      path: `${HttpTaskChat.pathOf(props.taskId)}/messages`,
      method: 'POST',
      body: { text: props.text },
      schema: transcriptEntrySchema,
    });
  }

  private async request<T>(props: {
    path: string;
    method: 'GET' | 'POST';
    body?: object;
    schema: z.ZodType<T>;
  }): Promise<T> {
    const headers = new Headers({ accept: 'application/json' });
    if (props.body !== undefined) {
      headers.set('content-type', 'application/json');
    }

    const response = await this.fetcher(this.endpoint.url(props.path), {
      method: props.method,
      credentials: 'include',
      headers,
      body: props.body === undefined ? null : JSON.stringify(props.body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    return this.endpoint.read({
      path: props.path,
      response,
      schema: props.schema,
    });
  }

  /** For the page: global `fetch`, which sends the Mission Control session cookie. */
  static inBrowser(props: { baseUrl: string }): HttpTaskChat {
    return new HttpTaskChat({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }

  private static pathOf(taskId: string): string {
    return `api/tasks/${encodeURIComponent(taskId)}`;
  }
}
