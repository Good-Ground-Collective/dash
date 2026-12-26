import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ChatTaskRepository } from '#src/tasks/repositories/tasks/chat-task-repository.ts';
import type { TaskAnnouncements } from '#src/tasks/services/task-announcements/task-announcements.ts';

const liveTaskQuestionWatchPropsSchema = z.object({
  liveEvents: z.custom<LiveEvents>(),
  chatTasks: z.custom<Pick<ChatTaskRepository, 'openForSession'>>(),
  announcements: z.custom<TaskAnnouncements>(),
});

const questionEventTypes: ReadonlySet<string> = new Set([
  'needs-you.opened',
  'question.closed',
]);

const sessionEventSchema = z.object({ sessionId: z.string().min(1) });

export interface TaskQuestionWatch {
  /** Starts listening. From then on, a question opening or closing in a chat's session tells the chat's listeners the task changed, so the page reads its open questions again. */
  start(): void;
}

/** Follows the questions the agents of chats ask, through the events Mission Control already publishes for them, so the questions module needs no knowledge of tasks. */
export class LiveTaskQuestionWatch implements TaskQuestionWatch {
  private readonly liveEvents: LiveEvents;
  private readonly chatTasks: Pick<ChatTaskRepository, 'openForSession'>;
  private readonly announcements: TaskAnnouncements;

  constructor(props: z.input<typeof liveTaskQuestionWatchPropsSchema>) {
    const parsed = liveTaskQuestionWatchPropsSchema.parse(props);
    this.liveEvents = parsed.liveEvents;
    this.chatTasks = parsed.chatTasks;
    this.announcements = parsed.announcements;
  }

  start(): void {
    this.liveEvents.subscribe((event) => {
      void this.heard(event);
    });
  }

  private async heard(event: LiveEvent): Promise<void> {
    try {
      await this.announceChatsOfSession(event);
    } catch (error) {
      DBOS.logger.warn(
        `Could not announce a chat's question change: ${String(error)}`,
      );
    }
  }

  private async announceChatsOfSession(event: LiveEvent): Promise<void> {
    const session = sessionEventSchema.safeParse(event.data);
    if (
      !questionEventTypes.has(event.type) ||
      event.audience.kind !== 'person' ||
      !session.success
    ) {
      return;
    }

    const tasks = await this.chatTasks.openForSession({
      benchOwnerUserId: event.audience.userId,
      sessionId: session.data.sessionId,
    });
    for (const task of tasks.filter((candidate) => candidate.kind === 'chat')) {
      await this.announcements.announce({ task, now: new Date() });
    }
  }
}
