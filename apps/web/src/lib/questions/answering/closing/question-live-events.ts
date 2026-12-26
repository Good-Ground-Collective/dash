import type { LiveEventDefinition } from '#lib/live/live-event-stream.ts';
import {
  type QuestionClosedEvent,
  questionClosedEventSchema,
} from '#lib/questions/answering/question-answer-contracts.ts';

/** The question events on Mission Control's `/events`. */
export class QuestionLiveEvents {
  static readonly CLOSED: LiveEventDefinition<QuestionClosedEvent> = {
    name: 'question.closed',
    schema: questionClosedEventSchema,
  };

  /**
   * The closing of one of the listed questions. `questionIds` is asked when an event arrives, so
   * it follows the chat the page shows now. While it answers `null`, any question's closing
   * counts, so a failed read gets another try.
   */
  static closedAmong(
    questionIds: () => readonly string[] | null,
  ): LiveEventDefinition<QuestionClosedEvent> {
    return {
      name: QuestionLiveEvents.CLOSED.name,
      schema: questionClosedEventSchema.refine(
        (closed) => questionIds()?.includes(closed.questionId) ?? true,
      ),
    };
  }
}
