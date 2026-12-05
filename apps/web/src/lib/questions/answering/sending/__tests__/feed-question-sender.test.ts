import { describe, expect, it } from 'vitest';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import { FeedQuestionSender } from '#lib/questions/answering/sending/feed-question-sender.ts';
import type { QuestionAnswerEntry } from '#lib/questions/answering/question-answer-contracts.ts';
import { QuestionClosedAnswerError } from '#lib/questions/answering/sending/question-closed-answer-error.ts';
import type { QuestionClosings } from '#lib/questions/answering/closing/question-closings.ts';
import { QuestionDraftSvelte } from '#lib/questions/answering/draft/question-draft.svelte.ts';
import { Asking } from '#lib/questions/answering/__tests__/support/asking.ts';

class Feed {
  readonly sent: {
    question: OpenQuestion;
    answers: readonly QuestionAnswerEntry[];
  }[] = [];
  failure: Error | null = null;
  release: (() => void) | null = null;

  answer = async (props: {
    question: OpenQuestion;
    answers: readonly QuestionAnswerEntry[];
  }): Promise<void> => {
    this.sent.push(props);
    if (this.release === null) {
      if (this.failure !== null) throw this.failure;
      return;
    }
    await new Promise<void>((resolve) => {
      this.release = resolve;
    });
  };
}

class Closings implements QuestionClosings {
  readonly sent = new Set<string>();
  readonly closed: string[] = [];
  closing = (): null => null;
  sentFromHere = (questionId: string): boolean => this.sent.has(questionId);
  markSent = (questionId: string): void => void this.sent.add(questionId);
  unmarkSent = (questionId: string): void => void this.sent.delete(questionId);
  recordClosed = (props: { questionId: string }): void => {
    this.closed.push(props.questionId);
  };
  start = (): (() => void) => () => {};
}

class Sending {
  static setup() {
    const feed = new Feed();
    const closings = new Closings();
    const question = Asking.card();
    const draft = new QuestionDraftSvelte({ ask: question.ask });
    draft.pick(0, 0);
    draft.pick(1, 1);
    const sender = new FeedQuestionSender({ feed, closings });
    return { feed, closings, question, draft, sender };
  }
}

describe('FeedQuestionSender', () => {
  it('sends the draft’s answers through the feed and leaves the draft idle once taken', async () => {
    const { feed, closings, question, draft, sender } = Sending.setup();

    await sender.send({ question, draft });

    expect(feed.sent).toEqual([
      {
        question,
        answers: [{ selected: ['Dense table'] }, { selected: ['Branch'] }],
      },
    ]);
    expect(draft.sendState).toBe('idle');
    expect(closings.sent.has(question.ask.questionId)).toBe(true);
  });

  it('keeps the picks and waits on Retry when the send fails, then resends the same answer', async () => {
    const { feed, closings, question, draft, sender } = Sending.setup();
    feed.failure = new Error('offline');

    await sender.send({ question, draft });

    expect(draft.sendState).toBe('failed');
    expect(draft.picked(0)).toEqual([0]);
    expect(closings.sent.has(question.ask.questionId)).toBe(false);

    feed.failure = null;
    await sender.send({ question, draft });

    expect(feed.sent).toHaveLength(2);
    expect(feed.sent[1]?.answers).toEqual(feed.sent[0]?.answers);
    expect(draft.sendState).toBe('idle');
  });

  it('records how the question ended when Mission Control says it had closed', async () => {
    const { feed, closings, question, draft, sender } = Sending.setup();
    feed.failure = new QuestionClosedAnswerError({
      closed: { outcome: 'answered', answeredIn: 'dash' },
    });

    await sender.send({ question, draft });

    expect(closings.closed).toEqual([question.ask.questionId]);
    expect(draft.sendState).toBe('idle');
  });

  it('does not send a second time while one is in flight', async () => {
    const { feed, question, draft, sender } = Sending.setup();
    feed.release = () => {};

    const first = sender.send({ question, draft });
    await sender.send({ question, draft });
    feed.release?.();
    await first;

    expect(feed.sent).toHaveLength(1);
  });
});
