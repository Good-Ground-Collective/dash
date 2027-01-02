import { vi } from 'vitest';
import { z } from 'zod';

import { CapableBenches } from '#src/tasks/__tests__/support/benches/capable-benches.ts';
import { InMemoryTaskAgents } from '#src/tasks/__tests__/support/agents/in-memory-task-agents.ts';
import { InMemoryObjectiveLinks } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import { InMemoryTaskImageServices } from '#src/tasks/__tests__/support/images/in-memory-task-image-services.ts';
import { TaskImageFixtures } from '#src/tasks/__tests__/support/images/task-image-fixtures.ts';
import { RecordedTaskChatEvents } from '#src/tasks/__tests__/support/services/recorded-task-chat-events.ts';
import { RecordedTaskChanges } from '#src/tasks/__tests__/support/services/recorded-task-changes.ts';
import { TaskBenchPrincipals } from '#src/tasks/__tests__/support/services/task-bench-principals.ts';
import {
  taskEpoch,
  taskIds,
  founding,
  foundingDesk,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskImageUploadResult } from '#src/tasks/images/contracts/task-image.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import {
  type BenchTaskQueue,
  LeasedBenchTaskQueue,
} from '#src/tasks/services/bench-task-queue/bench-task-queue.ts';
import {
  type BenchTaskChat,
  FencedBenchTaskChat,
} from '#src/tasks/chat/services/bench-task-chat/bench-task-chat.ts';
import {
  type OwnedTaskChats,
  StoredOwnedTaskChats,
} from '#src/tasks/chat/services/owned-task-chats/owned-task-chats.ts';
import { StoredBenchSlots } from '#src/tasks/slots/services/bench-slots/bench-slots.ts';
import { SessionTaskQuestions } from '#src/tasks/chat/services/task-questions/task-questions.ts';
import { StoredObjectiveLinks } from '#src/tasks/services/objective-links/objective-links.ts';
import { PrincipalOwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import {
  StoredOwnedTaskSettings,
  type OwnedTaskSettings,
} from '#src/tasks/services/owned-task-settings/owned-task-settings.ts';
import {
  OwnedTaskQueue,
  type TaskQueue,
} from '#src/tasks/services/task-queue/task-queue.ts';
import {
  EndingTaskSweep,
  type TaskSweep,
} from '#src/tasks/services/task-sweep/task-sweep.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const taskServicesWorldPropsSchema = z.object({
  unpairedBenches: z.custom<ReadonlySet<string>>().optional(),
  benchesElsewhere: z
    .custom<ReadonlySet<string>>()
    .optional()
    .describe('Benches that belong to another workspace.'),
});

/** The task services over the in-memory repositories, a `Date` that `startClock()` fakes from `taskEpoch` until the test calls `vi.useRealTimers()`, and a listener that records what it hears. */
export class TaskServicesWorld {
  readonly world = new InMemoryTaskWorld();
  readonly clock = {
    now: (): Date => new Date(),
    advance: (milliseconds: number): void => {
      vi.advanceTimersByTime(milliseconds);
    },
  };
  readonly heard = new RecordedTaskChanges();
  readonly changes = new ListenedTaskChanges();
  readonly chatEvents = new RecordedTaskChatEvents();
  /** The questions agents asked, which a chat shows while they are open. */
  readonly questions = new InMemoryAgentQuestions();
  readonly queue: TaskQueue;
  readonly settings: OwnedTaskSettings;
  readonly benchQueue: BenchTaskQueue;
  readonly chats: OwnedTaskChats;
  readonly benchChat: BenchTaskChat;
  readonly sweep: TaskSweep;
  /** The bench accounts the services look up, with a record of each lookup. */
  readonly principals: TaskBenchPrincipals;
  /** The benches whose daemon reports chat or agents. None does until a test allows it. */
  readonly capableBenches = new CapableBenches();
  /** The agents of the people in the tests. */
  readonly agents = new InMemoryTaskAgents();
  /** The images Ada sends, and the object store that keeps them. */
  readonly images = new InMemoryTaskImageServices({ world: this.world });
  private readonly objectiveLinks = new StoredObjectiveLinks({
    objectives: new InMemoryObjectiveLinks({
      visibleTo: () => foundingWorkspaceId,
    }),
  });

  constructor(props: z.input<typeof taskServicesWorldPropsSchema> = {}) {
    const parsed = taskServicesWorldPropsSchema.parse(props);
    this.principals = new TaskBenchPrincipals({
      unpaired: parsed.unpairedBenches,
      elsewhere: parsed.benchesElsewhere,
    });
    const { principals, changes } = this;
    changes.listen(this.heard);
    const { threads, tasks, settings, benchSettings } = this.world;
    const announcements = new ThreadedTaskAnnouncements({ threads, changes });

    const benches = new PrincipalOwnedTaskBenches({ principals, settings });
    this.settings = new StoredOwnedTaskSettings({
      benches,
      settings,
      benchSettings,
    });
    this.queue = new OwnedTaskQueue({
      benches,
      threads,
      tasks,
      announcements,
      objectives: this.objectiveLinks,
      capabilities: this.capableBenches,
      agents: this.agents,
      workspaces: this.world.workspaces,
    });
    this.benchQueue = this.benchQueueOver(announcements);
    this.chats = new StoredOwnedTaskChats({
      tasks,
      chatTasks: this.world.chatTasks,
      transcript: this.world.transcript,
      messages: this.world.chatMessages,
      announcements,
      events: this.chatEvents,
      sessionOptions: this.world.sessionOptions,
      questions: new SessionTaskQuestions({ questions: this.questions }),
      images: this.images.owned,
      workspaces: this.world.workspaces,
    });
    this.benchChat = new FencedBenchTaskChat({
      tasks,
      chatTasks: this.world.chatTasks,
      messages: this.world.chatMessages,
      transcript: this.world.transcript,
      events: this.chatEvents,
      controls: this.world.missionRunControls,
      announcements,
      sessionOptions: this.world.sessionOptions,
    });
    this.sweep = new EndingTaskSweep({
      tasks,
      chatTasks: this.world.chatTasks,
      messages: this.world.chatMessages,
      principals,
      announcements,
    });
  }

  /** Has every bench report personal work and gives Ada and Grace a token of their own, so their tasks with no agent can be claimed. */
  async allowPersonalWork(): Promise<void> {
    const { deskBench, spareBench, graceBench } = taskIds;
    this.capableBenches.allowPersonal(deskBench, spareBench, graceBench);
    await this.world.claudeTokens.holdOwnTokens();
  }

  /** Fakes `Date` from `taskEpoch`; the test restores it with `vi.useRealTimers()` in an `afterEach`. */
  startClock(): void {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(taskEpoch);
  }

  /** Ada asks her desk bench a question, in a new thread or as a follow-up in `threadId`, and answers the task as queued. */
  async asked(
    props: { question?: string; threadId?: string | undefined } = {},
  ): Promise<Task> {
    const request = {
      userId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      question: props.question ?? 'Which queue suits a long run?',
      benchId: taskIds.deskBench,
    };
    if (props.threadId === undefined) {
      return (await this.queue.create(request)).task;
    }
    return this.queue.followUp({ ...request, threadId: props.threadId });
  }

  /** Ada starts a chat on the desk bench, which reports chat. */
  async chatAsked(props: { question?: string } = {}): Promise<Task> {
    this.capableBenches.allowChat(taskIds.deskBench);
    const { task } = await this.queue.create({
      userId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      kind: 'chat',
      question: props.question ?? 'Can you look at the build?',
      benchId: taskIds.deskBench,
    });
    return task;
  }

  /** Ada starts a chat on the desk bench and the bench claims it. */
  async chatClaimed(
    props: { question?: string } = {},
  ): Promise<{ task: Task; claimId: string }> {
    const task = await this.chatAsked(props);
    const { payload } = await this.benchQueue.claim({
      ...foundingDesk,
      taskId: task.id,
    });
    return { task, claimId: payload.claimId };
  }

  /** Ada's desk bench claims a chat that runs a mission. */
  async missionClaimed(): Promise<{ task: Task; claimId: string }> {
    this.capableBenches.allowChat(taskIds.deskBench);
    const task = await TaskQueueing.queue(this.world, {
      kind: 'chat',
      mission: {
        objectiveId: 'I_epic',
        scopeKind: 'epic',
        scopeId: '12',
        settings: {
          trustedLogins: ['octocat'],
          baseBranch: 'main',
          ticketsInFlight: 1,
          sandbox: 'container',
        },
      },
    });
    const { payload } = await this.benchQueue.claim({
      ...foundingDesk,
      taskId: task.id,
    });
    return { task, claimId: payload.claimId };
  }

  /** Ada says `text` in the chat. */
  async said(taskId: string, text: string, imageIds: string[] = []) {
    return this.chats.send({
      userId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      taskId,
      text,
      imageIds,
      sendNow: false,
    });
  }

  /**
   * Ada, unless `userId` says who, changes the message on line `seq` of the chat, the first unless
   * said, to "New".
   */
  async edited(props: {
    taskId: string;
    seq?: number;
    sendNow?: boolean;
    userId?: string;
    workspaceId?: string;
  }) {
    return this.chats.edit({
      userId: props.userId ?? taskIds.ada,
      workspaceId: props.workspaceId ?? foundingWorkspaceId,
      taskId: props.taskId,
      seq: props.seq ?? 1,
      text: 'New',
      sendNow: props.sendNow ?? false,
    });
  }

  /** Ada uploads a new image for the chat and answers its id. */
  async uploaded(taskId: string, shade = 0): Promise<string> {
    const result = await this.upload(
      taskId,
      await TaskImageFixtures.png(shade),
    );
    if (result.outcome === 'refused') {
      throw new TypeError(result.message);
    }
    return result.image.sha256;
  }

  /** Ada sends `body` for the chat, named by its own digest. */
  async upload(taskId: string, body: Buffer): Promise<TaskImageUploadResult> {
    return this.images.owned.upload({
      userId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      taskId,
      sha256: TaskImageFixtures.sha256(body),
      body,
    });
  }

  /** The desk bench claims a new task of Ada's. */
  async claimed(
    props: { question?: string; threadId?: string | undefined } = {},
  ): Promise<{ task: Task; claimId: string }> {
    const task = await this.asked(props);
    const { payload } = await this.benchQueue.claim({
      ...foundingDesk,
      taskId: task.id,
    });
    return { task, claimId: payload.claimId };
  }

  /** The desk bench claims a new task of Ada's and ends it as `outcome`. */
  async ended(props: {
    outcome: 'done' | 'failed';
    question?: string;
    threadId?: string | undefined;
    answer?: string;
  }): Promise<Task> {
    const { task, claimId } = await this.claimed(props);
    return this.benchQueue.finish({
      ...foundingDesk,
      taskId: task.id,
      claimId,
      outcome: props.outcome,
      ...(props.outcome === 'failed'
        ? { failure: { code: 'runner_error', message: 'It crashed' } }
        : { answer: props.answer ?? 'An answer.' }),
    });
  }

  async stored(taskId: string): Promise<Task | null> {
    return this.world.tasks.find({ ...founding, taskId: taskId });
  }

  private benchQueueOver(
    announcements: ThreadedTaskAnnouncements,
  ): BenchTaskQueue {
    const { tasks, benchSettings, chatMessages, chatTasks } = this.world;
    return new LeasedBenchTaskQueue({
      tasks,
      slots: new StoredBenchSlots({ repository: this.world.benchSlots }),
      benchSettings,
      announcements,
      messages: chatMessages,
      chatTasks,
      capabilities: this.capableBenches,
      ...this.world.claudeTokens.queueServices,
    });
  }
}
