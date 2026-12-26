import { describe, expect, it } from 'vitest';
import { QuestionLiveEvents } from '#lib/questions/answering/closing/question-live-events.ts';

const ours = 'c0000000-0000-4000-8000-000000000001';
const theirs = 'c0000000-0000-4000-8000-000000000002';

class Closed {
  static event(questionId: string) {
    return {
      questionId,
      sessionId: 'session-1234567890',
      needsYouItemId: null,
      outcome: 'answered',
      answeredIn: 'terminal',
      reason: null,
    };
  }
}

describe('QuestionLiveEvents.closedAmong', () => {
  it('takes the closing of a listed question and no other, as the list is now', () => {
    let listed = [ours];
    const { schema } = QuestionLiveEvents.closedAmong(() => listed);

    expect(schema.safeParse(Closed.event(ours)).success).toBe(true);
    expect(schema.safeParse(Closed.event(theirs)).success).toBe(false);

    listed = [theirs];
    expect(schema.safeParse(Closed.event(theirs)).success).toBe(true);
    expect(schema.safeParse(Closed.event(ours)).success).toBe(false);
  });

  it('takes any closing while the questions are unknown', () => {
    const { schema } = QuestionLiveEvents.closedAmong(() => null);

    expect(schema.safeParse(Closed.event(theirs)).success).toBe(true);
  });
});
