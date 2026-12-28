import { z } from 'zod';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';
import {
  type CreatedTask,
  createdTaskSchema,
  type ResearchTask,
  type ResearchThread,
  type TaskBench,
  type TaskBenchSettingsChange,
  type TaskSettings,
  taskBenchesSchema,
  taskSchema,
  taskSettingsSchema,
  threadSchema,
  type ThreadDetail,
  threadDetailSchema,
  type ThreadStatus,
  type ThreadSummary,
  threadListSchema,
} from '#lib/api/tasks/task-contracts.ts';

export const httpTasksPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
  timeoutMs: z.number().int().positive().default(5000),
});

export type HttpTasksProps = z.input<typeof httpTasksPropsSchema>;

/**
 * The signed-in person's research threads and the tasks in them. Failures are
 * `MissionControlError`s: code `SIGN_IN_REQUIRED` when signed out, `TASK_NO_BENCH` (422) when no
 * bench was named and none is the default, and 404 for a thread, task or bench that isn't theirs.
 */
export interface TaskClient {
  threads(props: { status: ThreadStatus }): Promise<ThreadSummary[]>;
  thread(props: { threadId: string }): Promise<ThreadDetail>;
  /** The threads linked to an initiative or epic, newest first, each with its latest task. */
  objectiveThreads(props: { objectiveId: string }): Promise<ThreadSummary[]>;
  benches(): Promise<TaskBench[]>;
  defaultBenchId(): Promise<string | null>;
  /**
   * The default bench and every bench's limits in minutes and slots, defaults where unchosen.
   */
  settings(): Promise<TaskSettings>;
  /**
   * Saves the default bench and the settings of the benches named; a bench left out keeps its own.
   * 400 for a value out of range.
   */
  saveSettings(props: {
    defaultBenchId: string | null;
    benches: TaskBenchSettingsChange[];
  }): Promise<TaskSettings>;
  /** Starts a thread; with `objectiveId` it is linked to that initiative or epic. */
  ask(props: {
    question: string;
    benchId?: string | undefined;
    objectiveId?: string | undefined;
    /** `research` when left out. A chat needs a bench whose daemon reports chat. */
    kind?: 'research' | 'chat' | undefined;
    /** `local` lets a chat onto the local network. */
    network?: 'local' | undefined;
  }): Promise<CreatedTask>;
  followUp(props: {
    threadId: string;
    question: string;
    benchId?: string | undefined;
  }): Promise<ResearchTask>;
  markAnswered(props: { threadId: string }): Promise<ResearchThread>;
  cancel(props: { taskId: string }): Promise<ResearchTask>;
  /** Halts the chat's current turn and leaves the chat open; 409 for a task that is not a chat or has ended. */
  interrupt(props: { taskId: string }): Promise<ResearchTask>;
  retry(props: { taskId: string }): Promise<ResearchTask>;
}

/** Calls Mission Control's `/api/tasks` routes with credentials, from the web server. */
export class HttpTasks implements TaskClient {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;

  constructor(props: HttpTasksProps) {
    const valid = httpTasksPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
    this.timeoutMs = valid.timeoutMs;
  }

  async threads(props: { status: ThreadStatus }): Promise<ThreadSummary[]> {
    const path = `api/tasks/threads?status=${props.status}`;
    const list = await this.send({
      path,
      method: 'GET',
      schema: threadListSchema,
    });
    return list.threads;
  }

  thread(props: { threadId: string }): Promise<ThreadDetail> {
    return this.send({
      path: `api/tasks/threads/${encodeURIComponent(props.threadId)}`,
      method: 'GET',
      schema: threadDetailSchema,
    });
  }

  async objectiveThreads(props: {
    objectiveId: string;
  }): Promise<ThreadSummary[]> {
    const list = await this.send({
      path: `objectives/${encodeURIComponent(props.objectiveId)}/tasks`,
      method: 'GET',
      schema: threadListSchema,
    });
    return list.threads;
  }

  async benches(): Promise<TaskBench[]> {
    const list = await this.send({
      path: 'api/tasks/benches',
      method: 'GET',
      schema: taskBenchesSchema,
    });
    return list.benches;
  }

  async defaultBenchId(): Promise<string | null> {
    return (await this.settings()).defaultBenchId;
  }

  settings(): Promise<TaskSettings> {
    return this.send({
      path: 'api/tasks/settings',
      method: 'GET',
      schema: taskSettingsSchema,
    });
  }

  saveSettings(props: {
    defaultBenchId: string | null;
    benches: TaskBenchSettingsChange[];
  }): Promise<TaskSettings> {
    return this.send({
      path: 'api/tasks/settings',
      method: 'PUT',
      body: props,
      schema: taskSettingsSchema,
    });
  }

  ask(props: {
    question: string;
    benchId?: string | undefined;
    objectiveId?: string | undefined;
    kind?: 'research' | 'chat' | undefined;
    network?: 'local' | undefined;
  }): Promise<CreatedTask> {
    return this.send({
      path: 'api/tasks',
      method: 'POST',
      body: props,
      schema: createdTaskSchema,
    });
  }

  followUp(props: {
    threadId: string;
    question: string;
    benchId?: string | undefined;
  }): Promise<ResearchTask> {
    const { threadId, ...body } = props;
    return this.send({
      path: `api/tasks/threads/${encodeURIComponent(threadId)}/follow-ups`,
      method: 'POST',
      body,
      schema: taskSchema,
    });
  }

  markAnswered(props: { threadId: string }): Promise<ResearchThread> {
    return this.send({
      path: `api/tasks/threads/${encodeURIComponent(props.threadId)}/answered`,
      method: 'POST',
      schema: threadSchema,
    });
  }

  cancel(props: { taskId: string }): Promise<ResearchTask> {
    return this.send({
      path: `api/tasks/${encodeURIComponent(props.taskId)}/cancel`,
      method: 'POST',
      schema: taskSchema,
    });
  }

  interrupt(props: { taskId: string }): Promise<ResearchTask> {
    return this.send({
      path: `api/tasks/${encodeURIComponent(props.taskId)}/interrupt`,
      method: 'POST',
      schema: taskSchema,
    });
  }

  retry(props: { taskId: string }): Promise<ResearchTask> {
    return this.send({
      path: `api/tasks/${encodeURIComponent(props.taskId)}/retry`,
      method: 'POST',
      body: {},
      schema: taskSchema,
    });
  }

  private async send<T>(props: {
    path: string;
    method: 'GET' | 'POST' | 'PUT';
    body?: object;
    schema: z.ZodType<T>;
  }): Promise<T> {
    const response = await this.fetcher(this.endpoint.url(props.path), {
      method: props.method,
      credentials: 'include',
      headers:
        props.body === undefined
          ? { accept: 'application/json' }
          : { accept: 'application/json', 'content-type': 'application/json' },
      body: props.body === undefined ? null : JSON.stringify(props.body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    return this.endpoint.read({
      path: props.path,
      response,
      schema: props.schema,
    });
  }
}
