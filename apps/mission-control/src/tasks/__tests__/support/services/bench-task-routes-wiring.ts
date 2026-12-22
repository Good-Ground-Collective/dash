import type { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import type { InMemoryBenchRecords } from '#src/benches/__tests__/support/in-memory-bench-records.ts';
import type { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { InMemoryChatServices } from '#src/tasks/__tests__/support/chat/in-memory-chat-services.ts';
import type { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { BenchTaskChatRoutes } from '#src/tasks/exposures/bench-task-routes/bench-task-chat-routes.ts';
import { BenchTaskRoutes } from '#src/tasks/exposures/bench-task-routes/bench-task-routes.ts';
import { LeasedBenchTaskQueue } from '#src/tasks/services/bench-task-queue/bench-task-queue.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';

/** The routes a bench calls, over the in-memory task world. */
export class BenchTaskRoutesWiring {
  readonly routes: BenchTaskRoutes;
  readonly chatRoutes: BenchTaskChatRoutes;

  constructor(props: {
    accounts: ServiceAccountHarness;
    world: InMemoryTaskWorld;
    records: InMemoryBenchRecords;
    liveEvents: InProcessLiveEvents;
    announcements: TaskAnnouncements;
  }) {
    const { accounts, world, announcements } = props;
    const authentication = accounts.auth.agentAuthentication;
    const chat = new InMemoryChatServices({
      world,
      principals: accounts.repository,
      states: props.records,
      liveEvents: props.liveEvents,
      announcements,
    });

    this.routes = new BenchTaskRoutes({
      authentication,
      queue: new LeasedBenchTaskQueue({
        tasks: world.tasks,
        announcements,
        messages: world.chatMessages,
        chatTasks: world.chatTasks,
        chatSupport: chat.support,
      }),
    });
    this.chatRoutes = new BenchTaskChatRoutes({
      authentication,
      chat: chat.benchChat,
    });
  }
}
