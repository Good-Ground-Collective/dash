import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { DrizzleBenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { DrizzleAgentQuestionRepository } from '#src/questions/repositories/agent-questions/drizzle-agent-question-repository.ts';
import { DrizzleTaskChatMessageRepository } from '#src/tasks/repositories/task-chat-messages/task-chat-message-repository.ts';
import { DrizzleTaskSessionOptionsRepository } from '#src/tasks/repositories/task-session-options/task-session-options-repository.ts';
import { DrizzleTaskTranscriptRepository } from '#src/tasks/repositories/task-transcript/task-transcript-repository.ts';
import { DrizzleMissionRunControlRepository } from '#src/tasks/repositories/tasks/mission-run-control-repository.ts';
import {
  type ChatTaskRepository,
  DrizzleChatTaskRepository,
} from '#src/tasks/repositories/tasks/chat-task-repository.ts';
import type { TaskRepository } from '#src/tasks/repositories/tasks/task-repository.ts';
import {
  type BenchTaskChat,
  FencedBenchTaskChat,
} from '#src/tasks/chat/services/bench-task-chat/bench-task-chat.ts';
import {
  type ChatSessionOptions,
  ReportedChatSessionOptions,
} from '#src/tasks/chat/services/chat-session-options/chat-session-options.ts';
import {
  type OwnedTaskChats,
  StoredOwnedTaskChats,
} from '#src/tasks/chat/services/owned-task-chats/owned-task-chats.ts';
import type { OwnedTaskImages } from '#src/tasks/images/services/owned-task-images/owned-task-images.ts';
import {
  type BenchCapabilities,
  ReportedBenchCapabilities,
} from '#src/tasks/services/bench-capabilities/bench-capabilities.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';
import { PublishedTaskLiveUpdates } from '#src/tasks/services/task-live-updates/task-live-updates.ts';
import {
  LiveTaskQuestionWatch,
  type TaskQuestionWatch,
} from '#src/tasks/chat/services/task-question-watch/task-question-watch.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SessionTaskQuestions } from '#src/tasks/chat/services/task-questions/task-questions.ts';
import type { TaskChatMessageRepository } from '#src/tasks/repositories/task-chat-messages/task-chat-message-repository.ts';

/** Everything the chat part of tasks adds to the tasks module, built over one database. */
export interface TaskChatModule {
  chatTasks: ChatTaskRepository;
  /** The messages sent to chats, waiting for their bench. */
  messages: TaskChatMessageRepository;
  /** What a bench's daemon says it runs. */
  capabilities: BenchCapabilities;
  chatOptions: ChatSessionOptions;
  chats: OwnedTaskChats;
  benchChat: BenchTaskChat;
  questionWatch: TaskQuestionWatch;
}

/** Builds the chat services on the database: the transcript and the waiting messages are stored there, and the workspace is told over `liveEvents`. */
export class DrizzleTaskChatModule {
  static on(props: {
    database: Database;
    liveEvents: LiveEvents;
    principals: Pick<ServicePrincipalRepository, 'find'>;
    tasks: TaskRepository;
    announcements: TaskAnnouncements;
    images: Pick<OwnedTaskImages, 'check'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
  }): TaskChatModule {
    const { database, tasks, announcements } = props;
    const chatTasks = new DrizzleChatTaskRepository({ database });
    const transcript = new DrizzleTaskTranscriptRepository({ database });
    const messages = new DrizzleTaskChatMessageRepository({ database });
    const events = new PublishedTaskLiveUpdates({
      liveEvents: props.liveEvents,
    });
    const sessionOptions = new DrizzleTaskSessionOptionsRepository({
      database,
    });

    const capabilities = new ReportedBenchCapabilities({
      principals: props.principals,
      states: new DrizzleBenchStateRepository({ database }),
    });

    return {
      chatTasks,
      messages,
      capabilities,
      chatOptions: new ReportedChatSessionOptions({ tasks, sessionOptions }),
      chats: new StoredOwnedTaskChats({
        tasks,
        chatTasks,
        transcript,
        messages,
        announcements,
        events,
        questions: new SessionTaskQuestions({
          questions: new DrizzleAgentQuestionRepository({ database }),
        }),
        images: props.images,
        workspaces: props.workspaces,
        capabilities,
      }),
      benchChat: new FencedBenchTaskChat({
        tasks,
        chatTasks,
        messages,
        transcript,
        events,
        controls: new DrizzleMissionRunControlRepository({ database }),
        announcements,
        sessionOptions,
      }),
      questionWatch: new LiveTaskQuestionWatch({
        liveEvents: props.liveEvents,
        chatTasks,
        announcements,
      }),
    };
  }
}
