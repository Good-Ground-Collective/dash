import { createSubscriber } from 'svelte/reactivity';
import { z } from 'zod';
import type { LiveEventStream } from '#lib/live/live-event-stream.ts';
import type { QuestionClosedState } from '#lib/questions/answering/question-answer-contracts.ts';
import type {
  ClosedQuestion,
  QuestionClosings,
} from '#lib/questions/answering/closing/question-closings.ts';
import { QuestionLiveEvents } from '#lib/questions/answering/closing/question-live-events.ts';

const closingShownMs = 4000;

export const liveQuestionClosingsPropsSchema = z.object({
  stream: z.custom<LiveEventStream>(
    (value) => value instanceof Object && 'subscribe' in value,
  ),
});

export type LiveQuestionClosingsProps = z.input<
  typeof liveQuestionClosingsPropsSchema
>;

/** Keeps each closed question for four seconds, from `question.closed` or a 409, then marks it leaving. */
export class LiveQuestionClosings implements QuestionClosings {
  private readonly stream: LiveEventStream;
  private readonly closed = new Map<string, ClosedQuestion>();
  private readonly sent = new Set<string>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly changed = new Set<() => void>();
  private readonly track = createSubscriber((update) => {
    this.changed.add(update);
    return () => {
      this.changed.delete(update);
    };
  });

  constructor(props: LiveQuestionClosingsProps) {
    this.stream = liveQuestionClosingsPropsSchema.parse(props).stream;
  }

  closing(questionId: string): ClosedQuestion | null {
    this.track();
    return this.closed.get(questionId) ?? null;
  }

  markSent(questionId: string): void {
    this.sent.add(questionId);
  }

  sentFromHere(questionId: string): boolean {
    return this.sent.has(questionId);
  }

  unmarkSent(questionId: string): void {
    this.sent.delete(questionId);
  }

  recordClosed(props: {
    questionId: string;
    state: QuestionClosedState;
    reason?: 'away-off' | 'agent' | null;
  }): void {
    if (this.closed.has(props.questionId)) return;

    const entry: ClosedQuestion = {
      state: props.state,
      reason: props.reason ?? null,
      closedAt: new Date(),
      leaving: false,
    };
    this.closed.set(props.questionId, entry);
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      this.closed.set(props.questionId, { ...entry, leaving: true });
      this.notify();
    }, closingShownMs);
    this.timers.add(timer);
    this.notify();
  }

  start(): () => void {
    const stop = this.stream.subscribe({
      definition: QuestionLiveEvents.CLOSED,
      onEvent: (event) => {
        if (event.answeredIn === 'dash' && this.sent.has(event.questionId)) {
          return;
        }
        const state: QuestionClosedState = {
          outcome: event.outcome,
          answeredIn: event.answeredIn,
        };
        if (event.answers !== undefined) state.answers = event.answers;
        this.recordClosed({
          questionId: event.questionId,
          state,
          reason: event.reason,
        });
      },
    });

    return () => {
      stop();
      for (const timer of this.timers) clearTimeout(timer);
      this.timers.clear();
    };
  }

  private notify(): void {
    for (const update of this.changed) update();
  }
}
