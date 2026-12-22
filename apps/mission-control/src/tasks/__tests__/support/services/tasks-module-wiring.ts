import type { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { InMemoryBenchConfigs } from '#src/benches/__tests__/support/in-memory-bench-configs.ts';
import type { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import type { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import type { InMemoryTaskImageServices } from '#src/tasks/__tests__/support/images/in-memory-task-image-services.ts';
import { InMemoryChatServices } from '#src/tasks/__tests__/support/chat/in-memory-chat-services.ts';
import { InMemoryObjectiveLinks } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import type { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { TasksModule } from '#src/tasks/module.ts';
import { LeasedBenchTaskQueue } from '#src/tasks/services/bench-task-queue/bench-task-queue.ts';
import { StoredObjectiveLinks } from '#src/tasks/services/objective-links/objective-links.ts';
import { StoredOwnedTaskSettings } from '#src/tasks/services/owned-task-settings/owned-task-settings.ts';
import { PrincipalOwnedTaskBenches } from '#src/tasks/services/owned-task-benches/owned-task-benches.ts';
import { RepositoryOwnedTaskThreads } from '#src/tasks/services/owned-task-threads/owned-task-threads.ts';
import { ThreadedTaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { OwnerTaskBenchPicker } from '#src/tasks/services/task-bench-picker/task-bench-picker.ts';
import { ListenedTaskChanges } from '#src/tasks/services/task-changes/task-changes.ts';
import type { BenchChatSupport } from '#src/tasks/chat/services/bench-chat-support/bench-chat-support.ts';
import { OwnedTaskQueue } from '#src/tasks/services/task-queue/task-queue.ts';
import { EndingTaskSweep } from '#src/tasks/services/task-sweep/task-sweep.ts';

/** The tasks module over the in-memory task world, with the owner's accounts, the bench records and the questions agents asked. */
export class TasksModuleWiring {
  static over(props: {
    accounts: ServiceAccountHarness;
    world: InMemoryTaskWorld;
    records: InMemoryBenchRecords;
    questions: InMemoryAgentQuestions;
    liveEvents: InProcessLiveEvents;
    images: InMemoryTaskImageServices;
  }): TasksModule {
    const { accounts, world, records, liveEvents } = props;
    const { threads, tasks, chatTasks } = world;
    const changes = new ListenedTaskChanges();
    const announcements = new ThreadedTaskAnnouncements({ threads, changes });
    const chat = new InMemoryChatServices({
      world,
      principals: accounts.repository,
      states: records,
      questions: props.questions,
      liveEvents,
      announcements,
      images: props.images.owned,
    });

    return new TasksModule({
      authentication: accounts.auth.agentAuthentication,
      settings: TasksModuleWiring.settingsOf(props),
      queue: TasksModuleWiring.queueOf({
        ...props,
        announcements,
        chatSupport: chat.support,
      }),
      benchQueue: new LeasedBenchTaskQueue({
        tasks,
        benchSettings: world.benchSettings,
        announcements,
        messages: world.chatMessages,
        chatTasks,
        chatSupport: chat.support,
      }),
      chats: chat.chats,
      benchChat: chat.benchChat,
      questionWatch: chat.questionWatch,
      sweep: new EndingTaskSweep({
        tasks,
        chatTasks,
        principals: accounts.repository,
        announcements,
      }),
      changes,
      threads: new RepositoryOwnedTaskThreads({ threads, tasks }),
      benchPicker: new OwnerTaskBenchPicker({
        principals: accounts.repository,
        states: records,
        configs: new InMemoryBenchConfigs(),
      }),
      identity: accounts.auth.identity,
      liveEvents,
      images: props.images.owned,
      benchImages: props.images.bench,
      imageRemoval: props.images.removal,
    });
  }

  private static settingsOf(props: {
    accounts: ServiceAccountHarness;
    world: InMemoryTaskWorld;
  }): StoredOwnedTaskSettings {
    const { accounts, world } = props;
    return new StoredOwnedTaskSettings({
      benches: new PrincipalOwnedTaskBenches({
        principals: accounts.repository,
        settings: world.settings,
      }),
      settings: world.settings,
      benchSettings: world.benchSettings,
    });
  }

  private static queueOf(props: {
    accounts: ServiceAccountHarness;
    world: InMemoryTaskWorld;
    announcements: ThreadedTaskAnnouncements;
    chatSupport: BenchChatSupport;
  }): OwnedTaskQueue {
    const { accounts, world } = props;
    const { threads, tasks, settings } = world;
    return new OwnedTaskQueue({
      benches: new PrincipalOwnedTaskBenches({
        principals: accounts.repository,
        settings,
      }),
      threads,
      tasks,
      announcements: props.announcements,
      objectives: new StoredObjectiveLinks({
        objectives: new InMemoryObjectiveLinks({
          visibleTo: () => accounts.personIdOf({ email: 'ada@example.com' }),
        }),
      }),
      chatSupport: props.chatSupport,
    });
  }
}
