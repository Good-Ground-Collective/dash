import { z } from 'zod';

import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { InMemoryAgentQuestions } from '#src/questions/__tests__/support/in-memory-agent-questions.ts';
import { InMemoryTaskWorld } from '#src/tasks/__tests__/support/in-memory-task-world.ts';
import { ReportedBenchCapabilities } from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import { FencedBenchTaskChat } from '#src/tasks/chat/services/bench-task-chat/bench-task-chat.ts';
import { ReportedChatSessionOptions } from '#src/tasks/chat/services/chat-session-options/chat-session-options.ts';
import { StoredOwnedTaskChats } from '#src/tasks/chat/services/owned-task-chats/owned-task-chats.ts';
import type { OwnedTaskImages } from '#src/tasks/images/services/owned-task-images/owned-task-images.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { PublishedTaskLiveUpdates } from '#src/tasks/services/task-live-updates/task-live-updates.ts';
import { LiveTaskQuestionWatch } from '#src/tasks/chat/services/task-question-watch/task-question-watch.ts';
import { SessionTaskQuestions } from '#src/tasks/chat/services/task-questions/task-questions.ts';

const inMemoryChatServicesPropsSchema = z.object({
  world: z.instanceof(InMemoryTaskWorld),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  states: z.custom<Pick<BenchStateRepository, 'find'>>(),
  questions: z.custom<InMemoryAgentQuestions>().optional(),
  liveEvents: z.custom<LiveEvents>(),
  announcements: z.custom<TaskAnnouncements>(),
  images: z.custom<Pick<OwnedTaskImages, 'check'>>(),
});

/** The chat services over the in-memory task world, as the harnesses wire them. */
export class InMemoryChatServices {
  readonly capabilities: ReportedBenchCapabilities;
  readonly chatOptions: ReportedChatSessionOptions;
  readonly chats: StoredOwnedTaskChats;
  readonly benchChat: FencedBenchTaskChat;
  readonly questionWatch: LiveTaskQuestionWatch;

  constructor(props: z.input<typeof inMemoryChatServicesPropsSchema>) {
    const parsed = inMemoryChatServicesPropsSchema.parse(props);
    const { world, announcements, liveEvents } = parsed;
    const { tasks, chatTasks, transcript } = world;
    const messages = world.chatMessages;
    const events = new PublishedTaskLiveUpdates({ liveEvents });

    this.capabilities = new ReportedBenchCapabilities({
      principals: parsed.principals,
      states: parsed.states,
    });
    this.chatOptions = new ReportedChatSessionOptions({
      tasks,
      sessionOptions: world.sessionOptions,
    });
    this.chats = new StoredOwnedTaskChats({
      tasks,
      chatTasks,
      transcript,
      messages,
      announcements,
      events,
      questions: new SessionTaskQuestions({
        questions: parsed.questions ?? {
          listOpenForSession: async () => [],
          listForSession: async () => [],
        },
      }),
      images: parsed.images,
      workspaces: world.workspaces,
      capabilities: this.capabilities,
    });
    this.benchChat = new FencedBenchTaskChat({
      tasks,
      chatTasks,
      messages,
      transcript,
      events,
      controls: world.missionRunControls,
      announcements,
      sessionOptions: world.sessionOptions,
    });
    this.questionWatch = new LiveTaskQuestionWatch({
      liveEvents,
      chatTasks,
      announcements,
    });
  }
}
