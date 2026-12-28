import { z } from 'zod';

import {
  DrizzleNeedsYouItemQuestions,
  type NeedsYouItemQuestions,
} from '#src/agents/repositories/needs-you-items/needs-you-item-questions.ts';
import type {
  CancelledSessionQuestion,
  SessionQuestions,
} from '#src/agents/services/session-questions/session-questions.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';
import { DrizzleAgentQuestionLinkRepository } from '#src/questions/repositories/agent-question-links/agent-question-link-repository.ts';
import type { AgentQuestionLinkRepository } from '#src/questions/repositories/agent-question-links/agent-question-link-repository.ts';
import { DrizzleAgentQuestionRepository } from '#src/questions/repositories/agent-questions/drizzle-agent-question-repository.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import { QuestionClosedEvent } from '#src/questions/contracts/question-closed-event.ts';
import type { AgentQuestionRepository } from '#src/questions/repositories/agent-questions/agent-question-repository.ts';

const storedSessionQuestionsPropsSchema = z.object({
  questions: z.custom<AgentQuestionRepository>(),
  links:
    z.custom<Pick<AgentQuestionLinkRepository, 'hasOpenForNeedsYouItem'>>(),
  questionItems: z.custom<Pick<NeedsYouItemQuestions, 'lockOpenOfSession'>>(),
  liveEvents: z.custom<LiveEvents>(),
});

/** Ends a finished or lost session's open questions in the stored questions, and announces each as `question.closed`. A question whose Needs you item is still asking keeps both open: only the session ending cancels it. */
export class StoredSessionQuestions implements SessionQuestions {
  private readonly questions: AgentQuestionRepository;
  private readonly links: Pick<
    AgentQuestionLinkRepository,
    'hasOpenForNeedsYouItem'
  >;
  private readonly questionItems: Pick<
    NeedsYouItemQuestions,
    'lockOpenOfSession'
  >;
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof storedSessionQuestionsPropsSchema>) {
    const parsed = storedSessionQuestionsPropsSchema.parse(props);
    this.questions = parsed.questions;
    this.links = parsed.links;
    this.questionItems = parsed.questionItems;
    this.liveEvents = parsed.liveEvents;
  }

  async cancel(props: {
    principalId: string;
    sessionId: string;
    sparing?: readonly string[] | undefined;
    transaction: DatabaseExecutor | null;
    workspaceId?: string | undefined;
  }): Promise<CancelledSessionQuestion[]> {
    const cancelled = await this.questions.cancelSession(
      props.principalId,
      props.sessionId,
      props.transaction ?? undefined,
      props.sparing,
      props.workspaceId,
    );
    return cancelled.map((question) => ({
      questionId: question.id,
      sessionId: question.sessionId,
      needsYouItemId: question.needsYouItemId,
    }));
  }

  async askedItemIds(props: {
    principalId: string;
    sessionId: string;
    transaction: DatabaseExecutor | null;
  }): Promise<string[]> {
    const transaction = props.transaction ?? undefined;
    const items = await this.questionItems.lockOpenOfSession({
      reportedBy: props.principalId,
      sessionId: props.sessionId,
      transaction,
    });
    const asked: string[] = [];
    for (const item of items) {
      const hasOpen = await this.links.hasOpenForNeedsYouItem({
        needsYouItemId: item.id,
        transaction,
      });
      if (hasOpen) {
        asked.push(item.id);
      }
    }
    return asked;
  }

  announce(props: {
    ownerUserId: string;
    workspaceId: string;
    cancelled: CancelledSessionQuestion[];
  }): void {
    for (const question of props.cancelled) {
      this.liveEvents.publish(
        QuestionClosedEvent.of({
          userId: props.ownerUserId,
          workspaceId: props.workspaceId,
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
      links: new DrizzleAgentQuestionLinkRepository({
        database: props.database,
      }),
      questionItems: new DrizzleNeedsYouItemQuestions({
        database: props.database,
      }),
      liveEvents: props.liveEvents,
    });
  }
}
