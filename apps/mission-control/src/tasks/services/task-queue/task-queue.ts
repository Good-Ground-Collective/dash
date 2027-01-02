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
import type { NewThreadRequest } from '#src/tasks/services/task-queue/new-thread-request.ts';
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
import {
  type TaskStarterPresence,
  WorkspaceTaskStarterPresence,
} from '#src/tasks/services/task-starter-presence/task-starter-presence.ts';
import {
  StoredThreadAccess,
  type ThreadAccess,
} from '#src/tasks/services/thread-access/thread-access.ts';
import type { SignedInViewer } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const ownedTaskQueuePropsSchema = z.object({
  benches: z.custom<OwnedTaskBenches>(),
  threads: z.custom<ResearchThreadRepository>(),
  tasks: z.custom<TaskRepository>(),
  announcements: z.custom<TaskAnnouncements>(),
  objectives: z.custom<ObjectiveLinks>(),
  capabilities: z.custom<BenchCapabilities>(),
  agents: z.custom<AgentProfileLookup>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

const threadTitleMax = 200;

export interface TaskQueue {
  /** Starts a thread with its first question and queues the task to `benchId`, or to the person's default bench. With `agentId` the task runs as that agent and `TaskRouting.route` picks the bench, rejecting as it does; `followUp` and `retry` route the same way. With `objectiveId` the thread is linked to that initiative or epic, and the task carries its links and, for a GitHub epic, its repository. A `chat` kind starts a conversation whose first message is `question`. Rejects with `ObjectiveNotFoundError` for an objective the person cannot see, with `BenchNotFoundError` for a bench that is not of the workspace, with `TaskNoBenchError` when there is no bench to use, with `TaskBenchPersonalError` for a Personal bench that the thread's starter did not pair, on `followUp` and `retry` too, and with `TaskBenchCannotChatError` for a chat on a bench whose latest `bench.info` does not report chat. `network` is what the task may reach; `followUp` and `retry` take none and always queue for `internet`. A task that is refused leaves no thread behind, and leaves an answered thread answered. `title` names the thread in place of the start of `question`, and `repository` replaces the objective's; neither is checked here. With `preparationObjectiveId` the task prepares that objective, and is refused with `PreparationChatAlreadyOpenError` while another chat prepares it. */
  create(
    props: NewThreadRequest,
  ): Promise<{ thread: ResearchThread; task: Task }>;
  /**
   * Queues another question in a thread of the workspace, following the thread's latest `done`
   * task, and reopens the thread when it was answered. The thread's starter stays the task's owner,
   * whose Claude token the run draws on, and the person asking is its author. It runs as the agent
   * of the thread's most recently queued task, whatever its state, unless `agentId` names another or
   * is `null` to run as the starter. Rejects with `ThreadNotFoundError` for a thread that is not of
   * the workspace, with `ThreadIsMissionError` for a mission's thread, with `TaskStarterLeftError`
   * when someone else asks after the starter left, and as `create` does for the bench.
   */
  followUp(props: {
    userId: string;
    workspaceId: string;
    threadId: string;
    question: string;
    benchId?: string | undefined;
    agentId?: string | null | undefined;
  }): Promise<Task>;
  /**
   * Queues the question of a `failed` or `cancelled` task again in its thread, with the same parent,
   * to `benchId`, else the task's bench, else the person's default bench. The task's starter stays
   * its owner and the person asking is the new one's author. It keeps the task's agent when
   * `agentId` is left out, and always keeps its model and effort. An `agentId`, or `null` to run as
   * the starter, replaces the agent and is routed as a new task is. A retried preparation chat that
   * runs as an agent still prepares its objective, and is refused with
   * `PreparationChatAlreadyOpenError` while another chat prepares it. One retried with no agent is
   * an ordinary chat. Rejects with `TaskNotFoundError` for a task that is not of the workspace, with
   * `TaskNotRetryableError` for any other state, with `TaskIsMissionError` for a mission, and with
   * `TaskStarterLeftError` when someone else asks after the starter left.
   */
  retry(props: {
    userId: string;
    workspaceId: string;
    taskId: string;
    benchId?: string | undefined;
    agentId?: string | null | undefined;
  }): Promise<Task>;
  /** Cancels a `queued` task, or a `resumable` chat, at once. A `running` or `waiting_on_you` task is asked to stop: its bench hears so on its next renewal. It takes the tasks `StoppableTaskLookup` gives the person, and rejects with `TaskNotFoundError` for any other and with `TaskAlreadyEndedError` for one that ended. */
  cancel(props: SignedInViewer & { taskId: string }): Promise<Task>;
  /** Closes a thread of the workspace as answered. Rejects with `ThreadNotFoundError` for a thread that is not of the workspace. */
  markAnswered(props: {
    userId: string;
    workspaceId: string;
    threadId: string;
  }): Promise<ResearchThread>;
}

/** A member's side of the research queue. Every call but `cancel` is scoped to their active workspace: another one's bench, thread or task is "not found", never "forbidden". */
export class OwnedTaskQueue implements TaskQueue {
  private readonly routing: TaskRouting;
  private readonly succession: TaskAgentSuccession;
  private readonly cancellation: TaskCancellation;
  private readonly threads: ResearchThreadRepository;
  private readonly tasks: TaskRepository;
  private readonly announcements: TaskAnnouncements;
  private readonly objectives: ObjectiveLinks;
  private readonly capabilities: BenchCapabilities;
  private readonly starter: TaskStarterPresence;
  private readonly access: ThreadAccess;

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
    this.starter = new WorkspaceTaskStarterPresence(parsed);
    this.access = new StoredThreadAccess(parsed);
  }

  async create(
    props: NewThreadRequest,
  ): Promise<{ thread: ResearchThread; task: Task }> {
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
      workOwnerId: props.userId,
      agentId: props.agentId ?? null,
    });
    const kind = props.kind ?? 'research';
    await this.requireRunnable({ kind, benchId: bench.id });
    const repository = props.repository ?? objective?.repository ?? null;
    const now = new Date();

    const { thread, task } = await this.tasks.insertInNewThread({
      thread: {
        ownerUserId: props.userId,
        title: props.title ?? question.slice(0, threadTitleMax).trim(),
        scopeKind: objective?.scopeKind ?? null,
        scopeId: objective?.scopeId ?? null,
        ticketRef: null,
        repository,
      },
      task: {
        workspaceId: props.workspaceId,
        parentTaskId: null,
        origin: 'new',
        ownerUserId: props.userId,
        benchId: bench.id,
        benchName: bench.name,
        agentId,
        kind,
        question,
        repository,
        links: objective?.links ?? {},
        preparationObjectiveId: props.preparationObjectiveId,
        queuedAt: now,
        network: props.network,
      },
    });
    await this.announcements.announce({ task, now });
    return { thread, task };
  }

  async followUp(props: {
    userId: string;
    workspaceId: string;
    threadId: string;
    question: string;
    benchId?: string | undefined;
    agentId?: string | null | undefined;
  }): Promise<Task> {
    const question = taskQuestionSchema.parse(props.question);
    const thread = await this.access.require(props);
    const inThread = { workspaceId: thread.workspaceId, threadId: thread.id };
    const earlier = await this.tasks.listForThread(inThread);
    if (earlier.some((task) => task.mission !== null)) {
      throw new ThreadIsMissionError({ threadId: thread.id });
    }
    await this.starter.require({
      starterUserId: thread.ownerUserId,
      askingUserId: props.userId,
      workspaceId: thread.workspaceId,
    });
    const parent = await this.tasks.latestDone(inThread);
    const { bench, agentId } = await this.routing.route({
      ...props,
      workOwnerId: thread.ownerUserId,
      agentId: await this.succession.forFollowUp({
        ...inThread,
        agentId: props.agentId,
      }),
    });
    const links = await this.tasks.firstLinksForThread(inThread);
    const now = new Date();

    const task = await this.tasks.insert({
      workspaceId: props.workspaceId,
      threadId: thread.id,
      parentTaskId: parent?.id ?? null,
      origin: 'follow_up',
      ownerUserId: thread.ownerUserId,
      authorUserId: props.userId,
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
    userId: string;
    workspaceId: string;
    taskId: string;
    benchId?: string | undefined;
    agentId?: string | null | undefined;
  }): Promise<Task> {
    const failed = await this.tasks.find(props);
    if (failed === null) {
      throw new TaskNotFoundError({ taskId: props.taskId });
    }
    if (failed.state !== 'failed' && failed.state !== 'cancelled') {
      throw new TaskNotRetryableError({ taskId: props.taskId });
    }
    if (failed.mission !== null) {
      throw new TaskIsMissionError({ taskId: props.taskId });
    }

    const thread = await this.access.require({
      workspaceId: props.workspaceId,
      threadId: failed.threadId,
    });
    await this.starter.require({
      starterUserId: failed.ownerUserId,
      askingUserId: props.userId,
      workspaceId: failed.workspaceId,
    });
    const next = this.succession.forRetry({ ...props, failed });
    const { bench, agentId } = await this.routing.route({
      userId: props.userId,
      workspaceId: props.workspaceId,
      workOwnerId: failed.ownerUserId,
      benchId: props.benchId,
      ...next,
    });
    const now = new Date();

    const task = await this.tasks.insert({
      workspaceId: props.workspaceId,
      threadId: thread.id,
      parentTaskId: failed.parentTaskId,
      origin: 'retry',
      ownerUserId: failed.ownerUserId,
      authorUserId: props.userId,
      benchId: bench.id,
      benchName: bench.name,
      agentId,
      kind: failed.kind,
      question: failed.question,
      repository: failed.repository,
      links: failed.links,
      preparationObjectiveId: next.preparationObjectiveId,
      queuedAt: now,
      model: failed.model,
      effort: failed.effort,
    });
    await this.announcements.announce({ task, now });
    return task;
  }

  async cancel(props: SignedInViewer & { taskId: string }): Promise<Task> {
    return this.cancellation.cancel(props);
  }

  async markAnswered(props: {
    userId: string;
    workspaceId: string;
    threadId: string;
  }): Promise<ResearchThread> {
    const now = new Date();
    const found = await this.access.require(props);
    const place = { workspaceId: found.workspaceId, threadId: found.id };
    const thread = await this.threads.setStatus({
      ...place,
      status: 'answered',
      now,
    });
    if (thread === null) {
      throw new ThreadNotFoundError({ threadId: props.threadId });
    }

    const latest = (await this.tasks.listForThread(place)).at(-1);
    if (latest !== undefined) {
      await this.announcements.announceThread({ task: latest, thread });
    }
    return thread;
  }

  private async requireRunnable(props: {
    kind: TaskKind;
    benchId: string;
  }): Promise<void> {
    const { kind, benchId } = props;
    if (kind === 'chat' && !(await this.capabilities.of({ benchId })).chat) {
      throw new TaskBenchCannotChatError({ benchId });
    }
  }
}
