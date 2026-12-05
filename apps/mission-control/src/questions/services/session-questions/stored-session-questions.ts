import { z } from 'zod';

import type {
  CancelledSessionQuestion,
  SessionQuestions,
} from '#src/agents/services/session-questions/session-questions.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { DrizzleAgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import { QuestionClosedEvent } from '#src/questions/contracts/question-closed-event.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

const storedSessionQuestionsPropsSchema = z.object({
  questions: z.custom<AgentQuestionRepository>(),
  liveEvents: z.custom<LiveEvents>(),
});

/** Ends a finished or lost session's open questions in the stored questions, and announces each as `question.closed`. */
export class StoredSessionQuestions implements SessionQuestions {
  private readonly questions: AgentQuestionRepository;
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof storedSessionQuestionsPropsSchema>) {
    const parsed = storedSessionQuestionsPropsSchema.parse(props);
    this.questions = parsed.questions;
    this.liveEvents = parsed.liveEvents;
  }

  async cancel(props: {
    principalId: string;
    sessionId: string;
    transaction: DatabaseExecutor | null;
  }): Promise<CancelledSessionQuestion[]> {
    const cancelled = await this.questions.cancelSession(
      props.principalId,
      props.sessionId,
      props.transaction ?? undefined,
    );
    return cancelled.map((question) => ({
      questionId: question.id,
      sessionId: question.sessionId,
      needsYouItemId: question.needsYouItemId,
    }));
  }

  announce(props: {
    ownerUserId: string;
    cancelled: CancelledSessionQuestion[];
  }): void {
    for (const question of props.cancelled) {
      this.liveEvents.publish(
        QuestionClosedEvent.of({
          userId: props.ownerUserId,
          questionId: question.questionId,
          sessionId: question.sessionId,
          needsYouItemId: question.needsYouItemId,
          outcome: 'cancelled',
          answeredIn: null,
          reason: null,
        }),
      );
    }
  }

  /** Stored questions in `database`, for the agents module's triage to end a session's with. */
  static on(props: {
    database: Database;
    liveEvents: LiveEvents;
  }): StoredSessionQuestions {
    return new StoredSessionQuestions({
      questions: new DrizzleAgentQuestionRepository({
        database: props.database,
      }),
      liveEvents: props.liveEvents,
    });
  }
}
