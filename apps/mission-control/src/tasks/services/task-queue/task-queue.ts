import { z } from 'zod';

import type { ResearchThread, Task } from '#src/tasks/contracts/task.ts';
import { taskQuestionSchema } from '#src/tasks/contracts/task-question.ts';
import { type TaskKind } from '#src/tasks/definitions/task-states/task-states.ts';
import {
  TaskBenchCannotChatError,
  TaskIsMissionError,
  TaskNotFoundError,
  TaskNotRetryableError,
  ThreadIsMissionError,
  ThreadNotFoundError,
} from '#src/tasks/errors.ts';
import type { ResearchThreadRepository } from '#src/tasks/repositories/research-threads/research-thread-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import type { AgentProfileLookup } from '#src/agent-profiles/services/agent-profile-lookup/agent-profile-lookup.ts';
import type { BenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import type { ObjectiveLinks } from '#src/tasks/services/objective-links/objective-links.ts';
import type { OwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { StartedWork } from '#src/tasks/services/started-work/started-work.ts';
import {
  StoredTaskCancellation,
  type TaskCancellation,
} from '#src/tasks/services/task-cancellation/task-cancellation.ts';
import {
  type TaskAgentSuccession,
  ThreadTaskAgentSuccession,
} from '#src/tasks/services/task-agent-succession/task-agent-succession.ts';
import {
  AgentTaskRouting,
  type TaskRouting,
} from '#src/tasks/services/task-routing/task-routing.ts';

const ownedTaskQueuePropsSchema = z.object({
  benches: z.custom<OwnedTaskBenches>(),
  threads: z.custom<ResearchThreadRepository>(),
  tasks: z.custom<TaskRepository>(),
  announcements: z.custom<TaskAnnouncements>(),
  objectives: z.custom<ObjectiveLinks>(),
  capabilities: z.custom<BenchCapabilities>(),
  agents: z.custom<AgentProfileLookup>(),
});

const threadTitleMax = 200;

export interface TaskQueue {
  /** Starts a thread with its first question and queues the task to `benchId`, or to the person's default bench. With `agentId` the task runs as that agent and `TaskRouting.route` picks the bench, rejecting as it does; `followUp` and `retry` route the same way. With `objectiveId` the thread is linked to that initiative or epic, and the task carries its links and, for a GitHub epic, its repository. A `chat` kind starts a conversation whose first message is `question`. Rejects with `ObjectiveNotFoundError` for an objective the person cannot see, with `BenchNotFoundError` for a bench the person did not pair in the workspace, with `TaskNoBenchError` when there is no bench to use, and with `TaskBenchCannotChatError` for a chat on a bench whose latest `bench.info` does not report chat. */
  create(props: {
    ownerUserId: string;
    workspaceId: string;
    kind?: TaskKind | undefined;
    question: string;
    benchId?: string | undefined;
    objectiveId?: string | undefined;
    agentId?: string | undefined;
  }): Promise<{ thread: ResearchThread; task: Task }>;
  /**
   * Queues another question in the person's thread, following the thread's latest `done` task, and
   * reopens the thread when it was answered. It runs as the agent of the thread's most recently
   * queued task, whatever its state, unless `agentId` names another or is `null` to run as the
   * person. Rejects with `ThreadNotFoundError` for a thread that is not the person's in the
   * workspace, and as `create` does for the bench. Rejects with `ThreadIsMissionError` for a
   * mission's thread.
   */
  followUp(props: {
    ownerUserId: string;
    workspaceId: string;
    threadId: string;
    question: string;
    benchId?: string | undefined;
    agentId?: string | null | undefined;
  }): Promise<Task>;
  /**
   * Queues the question of a `failed` or `cancelled` task again in its thread, with the same
   * parent, to `benchId`, else the task's bench, else the person's default bench. It keeps the
   * task's agent when `agentId` is left out. An `agentId`, or `null` to run as the person, replaces
   * the agent and is routed as a new task is. Rejects with `TaskNotFoundError` for a task that is
   * not the person's in the workspace and with `TaskNotRetryableError` for any other state. Rejects
   * with `TaskIsMissionError` for a mission.
   */
  retry(props: {
    ownerUserId: string;
    workspaceId: string;
    taskId: string;
    benchId?: string | undefined;
    agentId?: string | null | undefined;
  }): Promise<Task>;
  /** Cancels a `queued` task, or a `resumable` chat, at once. A `running` or `waiting_on_you` task is asked to stop: its bench hears so on its next renewal. Rejects with `TaskNotFoundError` for a task that is not the person's and with `TaskAlreadyEndedError` for one that ended. */
  cancel(props: { ownerUserId: string; taskId: string }): Promise<Task>;
  /** Closes the person's thread as answered. Rejects with `ThreadNotFoundError` for a thread that is not the person's in the workspace. */
  markAnswered(props: {
    ownerUserId: string;
    workspaceId: string;
    threadId: string;
  }): Promise<ResearchThread>;
}

/** The person's side of the research queue. Every call but `cancel` is scoped to the person and their workspace: another one's bench, thread or task is "not found", never "forbidden". */
export class OwnedTaskQueue implements TaskQueue {
  private readonly routing: TaskRouting;
  private readonly succession: TaskAgentSuccession;
  private readonly cancellation: TaskCancellation;
  private readonly threads: ResearchThreadRepository;
  private readonly tasks: TaskRepository;
  private readonly announcements: TaskAnnouncements;
  private readonly objectives: ObjectiveLinks;
  private readonly capabilities: BenchCapabilities;

  constructor(props: z.input<typeof ownedTaskQueuePropsSchema>) {
    const parsed = ownedTaskQueuePropsSchema.parse(props);
    this.routing = new AgentTaskRouting(parsed);
    this.succession = new ThreadTaskAgentSuccession(parsed);
    this.cancellation = new StoredTaskCancellation(parsed);
    this.threads = parsed.threads;
    this.tasks = parsed.tasks;
    this.announcements = parsed.announcements;
    this.objectives = parsed.objectives;
    this.capabilities = parsed.capabilities;
  }

  async create(props: {
    ownerUserId: string;
    workspaceId: string;
    kind?: TaskKind | undefined;
    question: string;
    benchId?: string | undefined;
    objectiveId?: string | undefined;
    agentId?: string | undefined;
  }): Promise<{ thread: ResearchThread; task: Task }> {
    const question = taskQuestionSchema.parse(props.question);
    const objective =
      props.objectiveId === undefined
        ? null
        : await this.objectives.resolve({
            workspaceId: props.workspaceId,
            objectiveId: props.objectiveId,
          });
    const { bench, agentId } = await this.routing.route({
      ...props,
      agentId: props.agentId ?? null,
    });
    const kind = props.kind ?? 'research';
    if (
      kind === 'chat' &&
      !(await this.capabilities.of({ benchId: bench.id })).chat
    ) {
      throw new TaskBenchCannotChatError({ benchId: bench.id });
    }
    const now = new Date();

    const thread = await this.threads.insert({
      thread: {
        workspaceId: props.workspaceId,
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
      workspaceId: props.workspaceId,
      threadId: thread.id,
      parentTaskId: null,
      origin: 'new',
      ownerUserId: props.ownerUserId,
      benchId: bench.id,
      benchName: bench.name,
      agentId,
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
    workspaceId: string;
    threadId: string;
    question: string;
    benchId?: string | undefined;
    agentId?: string | null | undefined;
  }): Promise<Task> {
    const question = taskQuestionSchema.parse(props.question);
    const thread = await this.ownedThread(props);
    const earlier = await this.tasks.listForThread(thread.id);
    if (earlier.some((task) => task.mission !== null)) {
      throw new ThreadIsMissionError({ threadId: thread.id });
    }
    const parent = await this.tasks.latestDone(thread.id);
    const { bench, agentId } = await this.routing.route({
      ...props,
      agentId: await this.succession.forFollowUp({
        threadId: thread.id,
        agentId: props.agentId,
      }),
    });
    const links = await this.tasks.firstLinksForThread(thread.id);
    const now = new Date();

    await this.reopen({ thread, now });
    const task = await this.tasks.insert({
      workspaceId: props.workspaceId,
      threadId: thread.id,
      parentTaskId: parent?.id ?? null,
      origin: 'follow_up',
      ownerUserId: props.ownerUserId,
      benchId: bench.id,
      benchName: bench.name,
      agentId,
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
    workspaceId: string;
    taskId: string;
    benchId?: string | undefined;
    agentId?: string | null | undefined;
  }): Promise<Task> {
    const failed = StartedWork.by(
      props.ownerUserId,
      await this.tasks.find(props),
    );
    if (failed === null) {
      throw new TaskNotFoundError({ taskId: props.taskId });
    }
    if (failed.state !== 'failed' && failed.state !== 'cancelled') {
      throw new TaskNotRetryableError({ taskId: props.taskId });
    }
    if (failed.mission !== null) {
      throw new TaskIsMissionError({ taskId: props.taskId });
    }

    const thread = await this.ownedThread({
      ownerUserId: props.ownerUserId,
      workspaceId: props.workspaceId,
      threadId: failed.threadId,
    });
    const { bench, agentId } = await this.routing.route({
      ownerUserId: props.ownerUserId,
      workspaceId: props.workspaceId,
      benchId: props.benchId,
      ...this.succession.forRetry({ failed, agentId: props.agentId }),
    });
    const now = new Date();

    await this.reopen({ thread, now });
    const task = await this.tasks.insert({
      workspaceId: props.workspaceId,
      threadId: thread.id,
      parentTaskId: failed.parentTaskId,
      origin: 'retry',
      ownerUserId: props.ownerUserId,
      benchId: bench.id,
      benchName: bench.name,
      agentId,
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
    return this.cancellation.cancel(props);
  }

  async markAnswered(props: {
    ownerUserId: string;
    workspaceId: string;
    threadId: string;
  }): Promise<ResearchThread> {
    const now = new Date();
    const owned = await this.ownedThread(props);
    const thread = await this.threads.setStatus({
      workspaceId: owned.workspaceId,
      threadId: owned.id,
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

  private async ownedThread(props: {
    ownerUserId: string;
    workspaceId: string;
    threadId: string;
  }): Promise<ResearchThread> {
    const thread = StartedWork.by(
      props.ownerUserId,
      await this.threads.find(props),
    );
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
        workspaceId: props.thread.workspaceId,
        threadId: props.thread.id,
        status: 'open',
        now: props.now,
      });
    }
  }
}
