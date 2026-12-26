import { z } from 'zod';
import type { ChatQuestion } from '#lib/api/tasks/task-chat-contracts.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import type { QuestionClosings } from '#lib/questions/answering/closing/question-closings.ts';

export const missionDecisionsPropsSchema = z.object({
  questions: z
    .array(z.custom<ChatQuestion>())
    .default([])
    .describe('Every question the mission chat’s session asked, open or not.'),
  asked: z
    .array(z.custom<OpenQuestion>())
    .default([])
    .describe('Every question Needs you holds open.'),
  sessionId: z
    .string()
    .nullable()
    .default(null)
    .describe(
      'The session running the mission, whose subagents’ questions count too.',
    ),
  closings: z.custom<Pick<QuestionClosings, 'closing' | 'sentFromHere'>>(
    (value) => value instanceof Object && 'closing' in value,
  ),
});

export type MissionDecisionsProps = z.input<typeof missionDecisionsPropsSchema>;

/** One question of a mission still waiting for an answer. */
export interface MissionDecision {
  questionId: string;
  askedAt: Date;
  header: string;
  /** What was asked, `null` when neither the chat nor Needs you says. */
  text: string | null;
  /** The card Needs you holds it on, `null` until it has one. */
  card: OpenQuestion | null;
}

/**
 * The decisions waiting on a mission, oldest first: the open questions of its chat, and any its
 * session holds in Needs you that the chat does not list yet. A question closed anywhere, or
 * answered from this tab and gone from Needs you, no longer waits.
 */
export class MissionDecisions {
  readonly waiting: MissionDecision[];

  constructor(props: MissionDecisionsProps) {
    const { questions, asked, sessionId, closings } =
      missionDecisionsPropsSchema.parse(props);
    const cards = new Map(asked.map((card) => [card.ask.questionId, card]));
    const chatted = new Set(questions.map(({ questionId }) => questionId));

    const fromChat = questions
      .filter(({ status }) => status === 'open')
      .map((question) =>
        MissionDecisions.listed({
          question,
          card: cards.get(question.questionId) ?? null,
        }),
      );
    const fromSession = asked
      .filter(
        ({ item, ask }) =>
          item.sessionId === sessionId && !chatted.has(ask.questionId),
      )
      .map((card) => MissionDecisions.carried(card));

    this.waiting = [...fromChat, ...fromSession]
      .filter(
        ({ questionId, card }) =>
          closings.closing(questionId) === null &&
          (card !== null || !closings.sentFromHere(questionId)),
      )
      .toSorted(
        (left, right) => left.askedAt.getTime() - right.askedAt.getTime(),
      );
  }

  private static listed(props: {
    question: ChatQuestion;
    card: OpenQuestion | null;
  }): MissionDecision {
    const { question, card } = props;
    return {
      questionId: question.questionId,
      askedAt: new Date(question.askedAt),
      header: question.header,
      text: question.text || (card?.ask.questions[0]?.question ?? null),
      card,
    };
  }

  private static carried(card: OpenQuestion): MissionDecision {
    const [first] = card.ask.questions;
    return {
      questionId: card.ask.questionId,
      askedAt: card.ask.openedAt,
      header: first?.header ?? '',
      text: first?.question ?? null,
      card,
    };
  }
}
