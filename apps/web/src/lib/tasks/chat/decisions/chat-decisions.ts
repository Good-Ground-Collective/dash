import type { ChatQuestion } from '#lib/api/tasks/task-chat-contracts.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import type { QuestionClosings } from '#lib/questions/answering/closing/question-closings.ts';
import { QuestionAnswerWording } from '#lib/questions/answering/draft/question-answer-wording.ts';
import type {
  QuestionAnswerEntry,
  QuestionClosedState,
} from '#lib/questions/answering/question-answer-contracts.ts';

/**
 * How the questions a chat's agent asked read in its stream.
 */
export class ChatDecisions {
  static readonly ANSWERED = 'Answered';
  static readonly WITHDRAWN = 'Withdrawn';
  static readonly SESSION_ENDED = 'Session ended';
  static readonly EXPIRED = 'Expired';

  /**
   * The one question whose card takes the keys 1 to 4: the `focused` one while it is still to be
   * answered here, else the newest that is, or `null` when none is. `questions` are oldest first,
   * and `cards` are the ones the shared deck holds.
   */
  static takingKeys(props: {
    questions: readonly ChatQuestion[];
    cards: readonly OpenQuestion[];
    closings: Pick<QuestionClosings, 'closing'>;
    focused: string | null;
  }): string | null {
    const held = new Set(props.cards.map((card) => card.ask.questionId));
    const open = props.questions.filter(
      ({ questionId, status }) =>
        status === 'open' &&
        held.has(questionId) &&
        props.closings.closing(questionId) === null,
    );
    const taking =
      open.find(({ questionId }) => questionId === props.focused) ??
      open.at(-1);
    return taking?.questionId ?? null;
  }

  /**
   * What an answered or closed question folds to beside its header. Mission Control's answer wins
   * over the one the closing event carried, which wins over the one `sent` from this tab. `null`
   * while nothing says the question has ended.
   */
  static outcome(props: {
    question: ChatQuestion;
    closed: QuestionClosedState | null;
    sent: readonly QuestionAnswerEntry[] | null;
    expired: boolean;
  }): string | null {
    const { question, closed, sent } = props;
    const chosen = (question.answer ?? closed?.answers ?? sent ?? [])
      .map((entry) => QuestionAnswerWording.picked(entry))
      .filter((text) => text !== '');
    if (chosen.length > 0) return chosen.join(' · ');

    const ending =
      closed?.outcome ?? (question.status === 'open' ? null : question.status);
    if (ending === 'withdrawn') return ChatDecisions.WITHDRAWN;
    if (ending === 'cancelled') return ChatDecisions.SESSION_ENDED;
    if (ending !== null || sent !== null) return ChatDecisions.ANSWERED;
    return props.expired ? ChatDecisions.EXPIRED : null;
  }
}
