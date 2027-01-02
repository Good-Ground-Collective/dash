import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  chatCommandsSchema,
  type ChatMessageSettings,
  type ChatTask,
  chatTaskSchema,
  type SlashCommand,
  storedImageSchema,
  type TranscriptEntry,
  transcriptEntrySchema,
  type TranscriptPage,
  transcriptPageSchema,
} from '#lib/api/tasks/task-chat-contracts.ts';

export const httpTaskChatPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z.number().int().positive().default(5000),
  uploadTimeoutMs: z
    .number()
    .int()
    .positive()
    .default(60_000)
    .describe('How long one image upload may take.'),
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
  /**
   * The line numbered `seq` as it is stored now, or `null` when there is none.
   */
  line(props: { taskId: string; seq: number }): Promise<TranscriptEntry | null>;
  /** The commands and skills the chat can run. Rejects with a `MissionControlError` when refused, which includes a Mission Control that predates commands (404). */
  commands(props: { taskId: string }): Promise<SlashCommand[]>;
  /** Where the image `imageId` of the chat is drawn from: Mission Control's owner route, which answers the signed-in owner and nobody else. */
  imageUrl(props: { taskId: string; imageId: string }): string;
}

/** What the owner can do in a chat. */
export interface TaskChatWrites {
  /**
   * Says something in the chat, with the images `imageIds` from `uploadImage`, and answers the
   * stored line. Mission Control queues it for the agent, which reads it after its current step, or
   * at once with `sendNow`; a resumable chat is picked back up. Rejects with a
   * `MissionControlError` when refused, or a network error when it can't be reached.
   * `settings` changes the chat's model and effort with the message; a bench that takes none
   * refuses it with 422 `TASK_BENCH_NO_CHAT_SETTINGS`.
   */
  send(props: {
    taskId: string;
    text: string;
    imageIds?: readonly string[];
    sendNow?: boolean;
    settings?: ChatMessageSettings;
  }): Promise<TranscriptEntry>;
  /**
   * Changes the owner's waiting line `seq` to say `text`, and with `sendNow` has the agent read it
   * at once. Answers the stored line. Rejects with a `MissionControlError` when refused (409
   * `TASK_MESSAGE_ALREADY_TAKEN` once the agent has fetched it), or a network error when it can't
   * be reached.
   */
  edit(props: {
    taskId: string;
    seq: number;
    text: string;
    sendNow?: boolean;
  }): Promise<TranscriptEntry>;
  /** Sends one image to Mission Control, named by the sha256 of its bytes, and answers the id a message names to attach it. Sending the same image again answers the same id. Rejects with a `MissionControlError` when refused (422 for a size or type it won't take, 503 without artifact storage), or a network error when it can't be reached. */
  uploadImage(props: { taskId: string; file: Blob }): Promise<string>;
}

/** Calls Mission Control's chat routes under `/api/tasks/:taskId` with credentials. */
export class HttpTaskChat implements TaskChatReads, TaskChatWrites {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;
  private readonly uploadTimeoutMs: number;

  constructor(props: HttpTaskChatProps) {
    const valid = httpTaskChatPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
    this.uploadTimeoutMs = valid.uploadTimeoutMs;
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

  async line(props: {
    taskId: string;
    seq: number;
  }): Promise<TranscriptEntry | null> {
    const read = await this.request({
      path: `${HttpTaskChat.pathOf(props.taskId)}/transcript?afterSeq=${props.seq - 1}&limit=1`,
      method: 'GET',
      schema: transcriptPageSchema,
    });
    return read.entries.find(({ seq }) => seq === props.seq) ?? null;
  }

  async commands(props: { taskId: string }): Promise<SlashCommand[]> {
    const read = await this.request({
      path: `${HttpTaskChat.pathOf(props.taskId)}/commands`,
      method: 'GET',
      schema: chatCommandsSchema,
    });
    return read.commands;
  }

  edit(props: {
    taskId: string;
    seq: number;
    text: string;
    sendNow?: boolean;
  }): Promise<TranscriptEntry> {
    return this.request({
      path: `${HttpTaskChat.pathOf(props.taskId)}/messages/${props.seq}`,
      method: 'PATCH',
      body: {
        text: props.text,
        ...(props.sendNow === true && { sendNow: true }),
      },
      schema: transcriptEntrySchema,
    });
  }

  send(props: {
    taskId: string;
    text: string;
    imageIds?: readonly string[];
    sendNow?: boolean;
    settings?: ChatMessageSettings;
  }): Promise<TranscriptEntry> {
    return this.request({
      path: `${HttpTaskChat.pathOf(props.taskId)}/messages`,
      method: 'POST',
      body: {
        text: props.text,
        imageIds: props.imageIds ?? [],
        sendNow: props.sendNow ?? false,
        ...(props.settings !== undefined && { settings: props.settings }),
      },
      schema: transcriptEntrySchema,
    });
  }

  imageUrl(props: { taskId: string; imageId: string }): string {
    return this.endpoint
      .url(
        `${HttpTaskChat.pathOf(props.taskId)}/images/${encodeURIComponent(props.imageId)}`,
      )
      .toString();
  }

  async uploadImage(props: { taskId: string; file: Blob }): Promise<string> {
    const bytes = await props.file.arrayBuffer();
    const sha256 = await HttpTaskChat.sha256Of(bytes);
    const path = `${HttpTaskChat.pathOf(props.taskId)}/images/${sha256}`;

    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'PUT',
      credentials: 'include',
      headers: new Headers({
        accept: 'application/json',
        'content-type': props.file.type,
      }),
      body: bytes,
      signal: AbortSignal.timeout(this.uploadTimeoutMs),
    });

    const stored = await this.endpoint.read({
      path,
      response,
      schema: storedImageSchema,
    });
    return stored.id;
  }

  private async request<T>(props: {
    path: string;
    method: 'GET' | 'POST' | 'PATCH';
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

  private static async sha256Of(bytes: ArrayBuffer): Promise<string> {
    const digest = await crypto.subtle.digest('sha-256', bytes);
    return Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
  }

  private static pathOf(taskId: string): string {
    return `api/tasks/${encodeURIComponent(taskId)}`;
  }
}
