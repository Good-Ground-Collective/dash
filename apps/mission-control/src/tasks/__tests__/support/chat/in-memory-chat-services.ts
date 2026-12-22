import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import type { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { ReportedBenchChatSupport } from '#src/tasks/services/bench-chat-support/bench-chat-support.ts';
import { FencedBenchTaskChat } from '#src/tasks/services/bench-task-chat/bench-task-chat.ts';
import { StoredOwnedTaskChats } from '#src/tasks/services/owned-task-chats/owned-task-chats.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { PublishedTaskLiveUpdates } from '#src/tasks/services/task-live-updates/task-live-updates.ts';
import { LiveTaskQuestionWatch } from '#src/tasks/services/task-question-watch/task-question-watch.ts';
import { SessionTaskQuestions } from '#src/tasks/services/task-questions/task-questions.ts';

/** The chat services over the in-memory task world, as the harnesses wire them. */
export class InMemoryChatServices {
  readonly support: ReportedBenchChatSupport;
  readonly chats: StoredOwnedTaskChats;
  readonly benchChat: FencedBenchTaskChat;
  readonly questionWatch: LiveTaskQuestionWatch;

  constructor(props: {
    world: InMemoryTaskWorld;
    principals: Pick<ServicePrincipalRepository, 'find'>;
    states: Pick<BenchStateRepository, 'find'>;
    questions?: InMemoryAgentQuestions;
    liveEvents: LiveEvents;
    announcements: TaskAnnouncements;
  }) {
    const { world, announcements, liveEvents } = props;
    const { tasks, chatTasks, transcript } = world;
    const messages = world.chatMessages;
    const events = new PublishedTaskLiveUpdates({ liveEvents });

    this.support = new ReportedBenchChatSupport({
      principals: props.principals,
      states: props.states,
    });
    this.chats = new StoredOwnedTaskChats({
      tasks,
      chatTasks,
      transcript,
      messages,
      announcements,
      events,
      questions: new SessionTaskQuestions({
        questions: props.questions ?? { listOpenForSession: async () => [] },
      }),
    });
    this.benchChat = new FencedBenchTaskChat({
      tasks,
      chatTasks,
      messages,
      transcript,
      events,
    });
    this.questionWatch = new LiveTaskQuestionWatch({
      liveEvents,
      chatTasks,
      announcements,
    });
  }
}
