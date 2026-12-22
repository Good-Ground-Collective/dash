import { z } from 'zod';

import type {
  ResearchThread,
  Task,
  TaskSettings,
} from '#src/tasks/contracts/task.ts';
import { taskQuestionSchema } from '#src/tasks/contracts/task-question.ts';
import {
  type TaskKind,
  unheldTaskStates,
} from '#src/tasks/definitions/task-states/task-states.ts';
import {
  TaskAlreadyEndedError,
  TaskBenchCannotChatError,
  TaskNotFoundError,
  TaskNotRetryableError,
  ThreadNotFoundError,
} from '#src/tasks/errors.ts';
import type { ResearchThreadRepository } from '#src/tasks/repositories/research-threads/research-thread-repository.ts';
import type { TaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import type { BenchChatSupport } from '#src/tasks/chat/services/bench-chat-support/bench-chat-support.ts';
import type { ObjectiveLinks } from '#src/tasks/services/objective-links/objective-links.ts';
import type { OwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';

const ownedTaskQueuePropsSchema = z.object({
  benches: z.custom<OwnedTaskBenches>(),
  threads: z.custom<ResearchThreadRepository>(),
  tasks: z.custom<TaskRepository>(),
  settings: z.custom<TaskSettingsRepository>(),
  announcements: z.custom<TaskAnnouncements>(),
  objectives: z.custom<ObjectiveLinks>(),
  chatSupport: z.custom<BenchChatSupport>(),
});

const threadTitleMax = 200;

export interface TaskQueue {
  /** Starts a thread with its first question and queues the task to `benchId`, or to the person's default bench. With `objectiveId` the thread is linked to that initiative or epic, and the task carries its links and, for a GitHub epic, its repository. A `chat` kind starts a conversation whose first message is `question`. Rejects with `ObjectiveNotFoundError` for an objective the person cannot see, with `BenchNotFoundError` for a bench the person does not own, with `TaskNoBenchError` when there is no bench to use, and with `TaskBenchCannotChatError` for a chat on a bench whose latest `bench.info` does not report chat. */
  create(props: {
    ownerUserId: string;
    kind?: TaskKind | undefined;
    question: string;
    benchId?: string | undefined;
    objectiveId?: string | undefined;
  }): Promise<{ thread: ResearchThread; task: Task }>;
  /** Queues another question in the person's thread, following the thread's latest `done` task, and reopens the thread when it was answered. Rejects with `ThreadNotFoundError` for a thread that is not the person's, and as `create` does for the bench. */
  followUp(props: {
    ownerUserId: string;
    threadId: string;
    question: string;
    benchId?: string | undefined;
  }): Promise<Task>;
  /** Queues the question of a `failed` or `cancelled` task again in its thread, with the same parent, to `benchId`, else the task's bench, else the person's default bench. Rejects with `TaskNotFoundError` for a task that is not the person's and with `TaskNotRetryableError` for any other state. */
  retry(props: {
    ownerUserId: string;
    taskId: string;
    benchId?: string | undefined;
  }): Promise<Task>;
  /** Cancels a `queued` task, or a `resumable` chat, at once. A `running` or `waiting_on_you` task is asked to stop: its bench hears so on its next renewal. Rejects with `TaskNotFoundError` for a task that is not the person's and with `TaskAlreadyEndedError` for one that ended. */
  cancel(props: { ownerUserId: string; taskId: string }): Promise<Task>;
  /** Closes the person's thread as answered. Rejects with `ThreadNotFoundError` for a thread that is not the person's. */
  markAnswered(props: {
    ownerUserId: string;
    threadId: string;
  }): Promise<ResearchThread>;
  /** The bench tasks go to unless one is named, or `null` when none is set. */
  defaultBench(props: { ownerUserId: string }): Promise<string | null>;
  /** Sets the person's default bench, or clears it with `null`. Rejects with `BenchNotFoundError` for a bench the person does not own. */
  setDefaultBench(props: {
    ownerUserId: string;
    benchId: string | null;
  }): Promise<TaskSettings>;
}

/** The person's side of the research queue. Every call is scoped to the person: another person's bench, thread or task is "not found", never "forbidden". */
export class OwnedTaskQueue implements TaskQueue {
  private readonly benches: OwnedTaskBenches;
  private readonly threads: ResearchThreadRepository;
  private readonly tasks: TaskRepository;
  private readonly settings: TaskSettingsRepository;
  private readonly announcements: TaskAnnouncements;
  private readonly objectives: ObjectiveLinks;
  private readonly chatSupport: BenchChatSupport;

  constructor(props: z.input<typeof ownedTaskQueuePropsSchema>) {
    const parsed = ownedTaskQueuePropsSchema.parse(props);
    this.benches = parsed.benches;
    this.threads = parsed.threads;
    this.tasks = parsed.tasks;
    this.settings = parsed.settings;
    this.announcements = parsed.announcements;
    this.objectives = parsed.objectives;
    this.chatSupport = parsed.chatSupport;
  }

  async create(props: {
    ownerUserId: string;
    kind?: TaskKind | undefined;
    question: string;
    benchId?: string | undefined;
    objectiveId?: string | undefined;
  }): Promise<{ thread: ResearchThread; task: Task }> {
    const question = taskQuestionSchema.parse(props.question);
    const objective =
      props.objectiveId === undefined
        ? null
        : await this.objectives.resolve({
            ownerUserId: props.ownerUserId,
            objectiveId: props.objectiveId,
          });
    const bench = await this.benches.choose(props);
    const kind = props.kind ?? 'research';
    if (
      kind === 'chat' &&
      !(await this.chatSupport.supports({ benchId: bench.id }))
    ) {
      throw new TaskBenchCannotChatError({ benchId: bench.id });
    }
    const now = new Date();

    const thread = await this.threads.insert({
      thread: {
        ownerUserId: props.ownerUserId,
        title: question.slice(0, threadTitleMax).trim(),
        scopeKind: objective?.scopeKind ?? null,
        scopeId: objective?.scopeId ?? null,
        ticketRef: null,
        repository: objective?.repository ?? null,
      },
      now,
    });
    const task = await this.tasks.insert({
      threadId: thread.id,
      parentTaskId: null,
      origin: 'new',
      ownerUserId: props.ownerUserId,
      benchId: bench.id,
      benchName: bench.name,
      kind,
      question,
      repository: objective?.repository ?? null,
      links: objective?.links ?? {},
      queuedAt: now,
    });
    await this.announcements.announce({ task, now });
    return { thread, task };
  }

  async followUp(props: {
    ownerUserId: string;
    threadId: string;
    question: string;
    benchId?: string | undefined;
  }): Promise<Task> {
    const question = taskQuestionSchema.parse(props.question);
    const thread = await this.ownedThread(props);
    const bench = await this.benches.choose(props);
    const parent = await this.tasks.latestDone(thread.id);
    const links = await this.tasks.firstLinksForThread(thread.id);
    const now = new Date();

    await this.reopen({ thread, now });
    const task = await this.tasks.insert({
      threadId: thread.id,
      parentTaskId: parent?.id ?? null,
      origin: 'follow_up',
      ownerUserId: props.ownerUserId,
      benchId: bench.id,
      benchName: bench.name,
      kind: 'research',
      question,
      repository: thread.repository,
      links,
      queuedAt: now,
    });
    await this.announcements.announce({ task, now });
    return task;
  }

  async retry(props: {
    ownerUserId: string;
    taskId: string;
    benchId?: string | undefined;
  }): Promise<Task> {
    const failed = await this.tasks.find(props.ownerUserId, props.taskId);
    if (failed === null) {
      throw new TaskNotFoundError({ taskId: props.taskId });
    }
    if (failed.state !== 'failed' && failed.state !== 'cancelled') {
      throw new TaskNotRetryableError({ taskId: props.taskId });
    }

    const thread = await this.ownedThread({
      ownerUserId: props.ownerUserId,
      threadId: failed.threadId,
    });
    const bench = await this.benches.choose({
      ownerUserId: props.ownerUserId,
      benchId: props.benchId ?? failed.benchId ?? undefined,
    });
    const now = new Date();

    await this.reopen({ thread, now });
    const task = await this.tasks.insert({
      threadId: thread.id,
      parentTaskId: failed.parentTaskId,
      origin: 'retry',
      ownerUserId: props.ownerUserId,
      benchId: bench.id,
      benchName: bench.name,
      kind: failed.kind,
      question: failed.question,
      repository: failed.repository,
      links: failed.links,
      queuedAt: now,
    });
    await this.announcements.announce({ task, now });
    return task;
  }

  async cancel(props: { ownerUserId: string; taskId: string }): Promise<Task> {
    const task = await this.tasks.find(props.ownerUserId, props.taskId);
    if (task === null) {
      throw new TaskNotFoundError({ taskId: props.taskId });
    }

    const now = new Date();
    const request = { ownerUserId: props.ownerUserId, taskId: task.id, now };
    const cancelled = unheldTaskStates.some((state) => state === task.state)
      ? await this.tasks.cancelQueued(request)
      : null;
    if (cancelled !== null) {
      await this.announcements.announce({ task: cancelled, now });
      return cancelled;
    }

    const requested = await this.tasks.requestCancel(request);
    if (requested === null) {
      throw new TaskAlreadyEndedError({ taskId: props.taskId });
    }
    return requested;
  }

  async markAnswered(props: {
    ownerUserId: string;
    threadId: string;
  }): Promise<ResearchThread> {
    const now = new Date();
    const thread = await this.threads.setStatus({
      ownerUserId: props.ownerUserId,
      threadId: props.threadId,
      status: 'answered',
      now,
    });
    if (thread === null) {
      throw new ThreadNotFoundError({ threadId: props.threadId });
    }

    const latest = (await this.tasks.listForThread(thread.id)).at(-1);
    if (latest !== undefined) {
      await this.announcements.announceThread({ task: latest, thread });
    }
    return thread;
  }

  async defaultBench(props: { ownerUserId: string }): Promise<string | null> {
    const settings = await this.settings.get(props.ownerUserId);
    return settings?.defaultBenchId ?? null;
  }

  async setDefaultBench(props: {
    ownerUserId: string;
    benchId: string | null;
  }): Promise<TaskSettings> {
    if (props.benchId !== null) {
      await this.benches.require({
        ownerUserId: props.ownerUserId,
        benchId: props.benchId,
      });
    }
    return this.settings.put(props.ownerUserId, props.benchId);
  }

  private async ownedThread(props: {
    ownerUserId: string;
    threadId: string;
  }): Promise<ResearchThread> {
    const thread = await this.threads.find(props.ownerUserId, props.threadId);
    if (thread === null) {
      throw new ThreadNotFoundError({ threadId: props.threadId });
    }
    return thread;
  }

  private async reopen(props: {
    thread: ResearchThread;
    now: Date;
  }): Promise<void> {
    if (props.thread.status === 'answered') {
      await this.threads.setStatus({
        ownerUserId: props.thread.ownerUserId,
        threadId: props.thread.id,
        status: 'open',
        now: props.now,
      });
    }
  }
}
