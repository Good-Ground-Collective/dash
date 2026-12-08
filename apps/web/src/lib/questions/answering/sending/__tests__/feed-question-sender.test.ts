import { describe, expect, it } from 'vitest';
import type { SendHaptic } from '#lib/questions/answering/sending/send-haptic.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import { FeedQuestionSender } from '#lib/questions/answering/sending/feed-question-sender.ts';
import type { QuestionAnswerEntry } from '#lib/questions/answering/question-answer-contracts.ts';
import { QuestionClosedAnswerError } from '#lib/questions/answering/sending/question-closed-answer-error.ts';
import type { QuestionClosings } from '#lib/questions/answering/closing/question-closings.ts';
import { QuestionDraftSvelte } from '#lib/questions/answering/draft/question-draft.svelte.ts';
import { QuestionDeckSvelte } from '#lib/questions/answering/question-deck.svelte.ts';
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

class Haptic implements SendHaptic {
  confirmed = 0;
  confirmSent = (): void => {
    this.confirmed += 1;
  };
}

class Sending {
  static setup() {
    const feed = new Feed();
    const closings = new Closings();
    const haptic = new Haptic();
    const question = Asking.card();
    const draft = new QuestionDraftSvelte({ ask: question.ask });
    draft.pick(0, 0);
    draft.pick(1, 1);
    const sender = new FeedQuestionSender({ feed, closings, haptic });
    return { feed, closings, haptic, question, draft, sender };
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

describe('FeedQuestionSender haptic', () => {
  it('requests one haptic only once the send is confirmed', async () => {
    const { feed, haptic, question, draft, sender } = Sending.setup();
    feed.release = () => {};

    const pending = sender.send({ question, draft });
    expect(haptic.confirmed).toBe(0);
    feed.release?.();
    await pending;

    expect(haptic.confirmed).toBe(1);
  });

  it('requests no haptic when the send fails, including a failed Retry', async () => {
    const { feed, haptic, question, draft, sender } = Sending.setup();
    feed.failure = new Error('offline');

    await sender.send({ question, draft });
    await sender.send({ question, draft });

    expect(feed.sent).toHaveLength(2);
    expect(haptic.confirmed).toBe(0);
  });

  it('requests a haptic when Retry succeeds after a failure', async () => {
    const { feed, haptic, question, draft, sender } = Sending.setup();
    feed.failure = new Error('offline');
    await sender.send({ question, draft });
    feed.failure = null;

    await sender.send({ question, draft });

    expect(haptic.confirmed).toBe(1);
  });

  it('requests no haptic when the question had already closed', async () => {
    const { feed, haptic, question, draft, sender } = Sending.setup();
    feed.failure = new QuestionClosedAnswerError({
      closed: { outcome: 'answered', answeredIn: 'dash' },
    });

    await sender.send({ question, draft });

    expect(haptic.confirmed).toBe(0);
  });
});

describe('FeedQuestionSender after the stack reorders', () => {
  it('posts the id of the question whose option was chosen when another arrives between choosing and sending', async () => {
    const { feed, closings, haptic } = Sending.setup();
    const sender = new FeedQuestionSender({ feed, closings, haptic });
    const deck = new QuestionDeckSvelte({ closings });
    const chosen = Asking.card();
    const arrival = Asking.card({
      itemId: 'aaaaaaaa-0000-4000-8000-000000000002',
      questionId: 'c0000000-0000-4000-8000-000000000002',
    });
    deck.observe([chosen]);
    deck.hold(chosen.ask.questionId);
    deck.draftOf(chosen).pick(0, 1);
    deck.draftOf(chosen).pick(1, 0);

    deck.observe([arrival]);
    const card = deck.cards.find(
      (candidate) => candidate.ask.questionId === chosen.ask.questionId,
    );
    expect(card).toBe(chosen);
    await sender.send({ question: chosen, draft: deck.draftOf(chosen) });

    expect(feed.sent).toHaveLength(1);
    expect(feed.sent[0]?.question.ask.questionId).toBe(chosen.ask.questionId);
    expect(feed.sent[0]?.answers[0]?.selected).toEqual(['Grouped by bench']);
    expect(deck.draftOf(arrival).complete).toBe(false);
  });
});
