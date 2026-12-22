import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { SessionQuestions } from '#src/agents/services/session-questions/session-questions.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { AuthModule } from '#src/auth/module.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { DrizzleBenchConfigRepository } from '#src/benches/repositories/bench-configs/bench-config-repository.ts';
import { DrizzleBenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { DrizzleObjectiveLinkReader } from '#src/objectives/repositories/objective-records/objective-link-reader.ts';
import { ObjectiveTaskRoutes } from '#src/tasks/exposures/objective-task-routes/objective-task-routes.ts';
import { BenchTaskChatRoutes } from '#src/tasks/exposures/bench-task-routes/bench-task-chat-routes.ts';
import { BenchTaskRoutes } from '#src/tasks/exposures/bench-task-routes/bench-task-routes.ts';
import { TaskChatRoutes } from '#src/tasks/exposures/task-routes/task-chat-routes.ts';
import { TaskSettingsRoutes } from '#src/tasks/exposures/task-routes/task-settings-routes.ts';
import { TaskThreadRoutes } from '#src/tasks/exposures/task-routes/task-thread-routes.ts';
import { DrizzleResearchThreadRepository } from '#src/tasks/repositories/research-threads/research-thread-repository.ts';
import { DrizzleTaskBenchSettingsRepository } from '#src/tasks/repositories/task-bench-settings/task-bench-settings-repository.ts';
import { DrizzleTaskSettingsRepository } from '#src/tasks/repositories/task-settings/task-settings-repository.ts';
import { DrizzleTaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import type { BenchTaskChat } from '#src/tasks/chat/services/bench-task-chat/bench-task-chat.ts';
import {
  type BenchTaskQueue,
  LeasedBenchTaskQueue,
} from '#src/tasks/services/bench-task-queue/bench-task-queue.ts';
import { StoredObjectiveLinks } from '#src/tasks/services/objective-links/objective-links.ts';
import type { BenchChatSupport } from '#src/tasks/chat/services/bench-chat-support/bench-chat-support.ts';
import type { OwnedTaskChats } from '#src/tasks/chat/services/owned-task-chats/owned-task-chats.ts';
import { DrizzleTaskChatModule } from '#src/tasks/chat/module.ts';
import type { TaskQuestionWatch } from '#src/tasks/chat/services/task-question-watch/task-question-watch.ts';
import {
  StoredOwnedTaskSettings,
  type OwnedTaskSettings,
} from '#src/tasks/services/owned-task-settings/owned-task-settings.ts';
import { PrincipalOwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import {
  type OwnedTaskThreads,
  RepositoryOwnedTaskThreads,
} from '#src/tasks/services/owned-task-threads/owned-task-threads.ts';
import { PublishedTaskLiveUpdates } from '#src/tasks/services/task-live-updates/task-live-updates.ts';
import {
  OwnerTaskBenchPicker,
  type TaskBenchPicker,
} from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import {
  ListenedTaskChanges,
  type TaskChanges,
} from '#src/tasks/services/task-changes/task-changes.ts';
import { TaskQuestionCloser } from '#src/tasks/services/task-question-closer/task-question-closer.ts';
import {
  OwnedTaskQueue,
  type TaskQueue,
} from '#src/tasks/services/task-queue/task-queue.ts';
import {
  EndingTaskSweep,
  type TaskSweep,
} from '#src/tasks/services/task-sweep/task-sweep.ts';
import { DbosTaskSweepWorkflows } from '#src/tasks/services/task-sweep-workflows/task-sweep-workflows.ts';

const tasksModulePropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  queue: z.custom<TaskQueue>(),
  settings: z.custom<OwnedTaskSettings>(),
  benchQueue: z.custom<BenchTaskQueue>(),
  sweep: z.custom<TaskSweep>(),
  changes: z.custom<TaskChanges>(),
  threads: z.custom<OwnedTaskThreads>(),
  benchPicker: z.custom<TaskBenchPicker>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  liveEvents: z.custom<LiveEvents>(),
  chats: z.custom<OwnedTaskChats>(),
  benchChat: z.custom<BenchTaskChat>(),
  questionWatch: z.custom<TaskQuestionWatch>(),
});

/**
 * Research tasks: questions a person queues to one of their own benches, where a full agent with a shell answers them. A bench takes a task under a claim that lapses unless it keeps renewing it, and Dash ends the task as `bench_lost` when it does not, never queueing it again, since the agent may already have changed things. Only the bench's owner may queue to it, and only a bench paired with `bench:tasks` may take tasks. A chat is a task of kind `chat` that a bench keeps alive while the owner talks to it: the owner's messages wait in Mission Control until the bench acknowledges them, the agent's finished lines are stored as a transcript, and its streamed text reaches only the owner's open page. A chat whose runner exited is `resumable`, holds no slot, and is queued again by the owner's next message. `changes` tells every listener about each change to a task and each ending, so live events and open permission prompts follow tasks without these services knowing of them.
 */
export class TasksModule implements HttpModule, WorkflowModule {
  readonly plugin: FastifyPluginAsyncZod;
  readonly queue: TaskQueue;
  readonly benchQueue: BenchTaskQueue;
  readonly changes: TaskChanges;
  private readonly workflows: DbosTaskSweepWorkflows;

  constructor(input: z.input<typeof tasksModulePropsSchema>) {
    const props = tasksModulePropsSchema.parse(input);

    this.queue = props.queue;
    this.benchQueue = props.benchQueue;
    this.changes = props.changes;
    this.workflows = new DbosTaskSweepWorkflows({ sweep: props.sweep });

    props.changes.listen(
      new PublishedTaskLiveUpdates({ liveEvents: props.liveEvents }),
    );
    props.questionWatch.start();

    const threadRoutes = new TaskThreadRoutes({
      queue: props.queue,
      threads: props.threads,
      identity: props.identity,
    });
    const settingsRoutes = new TaskSettingsRoutes({
      settings: props.settings,
      benchPicker: props.benchPicker,
      identity: props.identity,
    });
    const objectiveRoutes = new ObjectiveTaskRoutes({
      threads: props.threads,
      identity: props.identity,
    });
    const benchRoutes = new BenchTaskRoutes({
      authentication: props.authentication,
      queue: props.benchQueue,
    });

    const chatRoutes = new TaskChatRoutes({
      chats: props.chats,
      identity: props.identity,
    });
    const benchChatRoutes = new BenchTaskChatRoutes({
      authentication: props.authentication,
      chat: props.benchChat,
    });

    this.plugin = async (app) => {
      threadRoutes.register(app);
      chatRoutes.register(app);
      settingsRoutes.register(app);
      objectiveRoutes.register(app);
      benchRoutes.register(app);
      benchChatRoutes.register(app);
    };
  }

  registerWorkflows(): void {
    this.workflows.registerWorkflows();
  }

  async activate(): Promise<void> {
    await this.workflows.activate();
  }

  /** Wires the module from what the composition root already holds. Tasks are stored in `database`, benches are read from their service accounts and call with keys `auth` checks, owners are known by `auth`'s identity, `liveEvents` carries task changes to the web client, and `sessionQuestions` closes the prompts of a task that ended. */
  static on(props: {
    database: Database;
    auth: Pick<AuthModule, 'identity' | 'agentAuthentication'>;
    liveEvents: LiveEvents;
    sessionQuestions: SessionQuestions;
  }): TasksModule {
    const { database, sessionQuestions } = props;
    const threads = new DrizzleResearchThreadRepository({ database });
    const tasks = new DrizzleTaskRepository({ database });
    const settings = new DrizzleTaskSettingsRepository({ database });
    const benchSettings = new DrizzleTaskBenchSettingsRepository({ database });
    const principals = new DrizzleServicePrincipalRepository({ database });
    const changes = new ListenedTaskChanges();
    changes.listen(new TaskQuestionCloser({ questions: sessionQuestions }));
    const announcements = new ThreadedTaskAnnouncements({ threads, changes });
    const chat = DrizzleTaskChatModule.on({
      database,
      liveEvents: props.liveEvents,
      principals,
      tasks,
      announcements,
    });
    const { chatTasks } = chat;

    const benches = new PrincipalOwnedTaskBenches({ principals, settings });

    return new TasksModule({
      authentication: props.auth.agentAuthentication,
      settings: TasksModule.settingsOn({ benches, settings, benchSettings }),
      queue: TasksModule.queueOn({
        database,
        benches,
        threads,
        tasks,
        announcements,
        chatSupport: chat.support,
      }),
      benchQueue: new LeasedBenchTaskQueue({
        tasks,
        benchSettings,
        announcements,
        messages: chat.messages,
        chatTasks,
        chatSupport: chat.support,
      }),
      sweep: new EndingTaskSweep({
        tasks,
        chatTasks,
        principals,
        announcements,
      }),
      changes,
      threads: new RepositoryOwnedTaskThreads({ threads, tasks }),
      benchPicker: TasksModule.benchPickerOn({ database, principals }),
      identity: props.auth.identity,
      liveEvents: props.liveEvents,
      chats: chat.chats,
      benchChat: chat.benchChat,
      questionWatch: chat.questionWatch,
    });
  }

  private static settingsOn(props: {
    benches: PrincipalOwnedTaskBenches;
    settings: DrizzleTaskSettingsRepository;
    benchSettings: DrizzleTaskBenchSettingsRepository;
  }): OwnedTaskSettings {
    return new StoredOwnedTaskSettings(props);
  }

  private static benchPickerOn(props: {
    database: Database;
    principals: DrizzleServicePrincipalRepository;
  }): TaskBenchPicker {
    const { database, principals } = props;
    return new OwnerTaskBenchPicker({
      principals,
      states: new DrizzleBenchStateRepository({ database }),
      configs: new DrizzleBenchConfigRepository({ database }),
    });
  }

  private static queueOn(props: {
    database: Database;
    benches: PrincipalOwnedTaskBenches;
    threads: DrizzleResearchThreadRepository;
    tasks: DrizzleTaskRepository;
    announcements: ThreadedTaskAnnouncements;
    chatSupport: BenchChatSupport;
  }): TaskQueue {
    return new OwnedTaskQueue({
      benches: props.benches,
      threads: props.threads,
      tasks: props.tasks,
      announcements: props.announcements,
      objectives: new StoredObjectiveLinks({
        objectives: new DrizzleObjectiveLinkReader({
          database: props.database,
        }),
      }),
      chatSupport: props.chatSupport,
    });
  }
}
