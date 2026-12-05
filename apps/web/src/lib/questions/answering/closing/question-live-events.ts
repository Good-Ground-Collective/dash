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
}
