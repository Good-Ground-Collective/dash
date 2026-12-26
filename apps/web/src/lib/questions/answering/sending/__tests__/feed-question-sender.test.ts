import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedQuestionSender } from '#lib/questions/answering/sending/feed-question-sender.ts';
import { QuestionClosedAnswerError } from '#lib/questions/answering/sending/question-closed-answer-error.ts';
import { QuestionDraftSvelte } from '#lib/questions/answering/draft/question-draft.svelte.ts';
import { CountingHaptic } from '#lib/questions/answering/sending/__tests__/support/counting-haptic.ts';
import { RecordingClosings } from '#lib/questions/answering/sending/__tests__/support/recording-closings.ts';
import { RecordingFeed } from '#lib/questions/answering/sending/__tests__/support/recording-feed.ts';
import { Asking } from '#lib/questions/answering/__tests__/support/asking.ts';

class Sending {
  static setup() {
    const feed = new RecordingFeed();
    const closings = new RecordingClosings();
    const haptic = new CountingHaptic();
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

  it('sends nothing for a question the viewer may not answer', async () => {
    const { feed, question, draft, sender } = Sending.setup();
    const watched = { ...question, ask: { ...question.ask, mayAnswer: false } };

    await sender.send({ question: watched, draft });

    expect(feed.sent).toEqual([]);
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

class Permitting {
  static readonly NOW = new Date('2026-12-11T12:00:00.000Z');

  static setup(props: { expiresInMs: number }) {
    const feed = new RecordingFeed();
    const closings = new RecordingClosings();
    const question = Asking.permission({
      expiresAt: new Date(Permitting.NOW.getTime() + props.expiresInMs),
    });
    const draft = new QuestionDraftSvelte({ ask: question.ask });
    const sender = new FeedQuestionSender({
      feed,
      closings,
      haptic: new CountingHaptic(),
    });
    return { feed, closings, question, draft, sender };
  }
}

describe('FeedQuestionSender on a permission ask', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Permitting.NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends the decision with no answers', async () => {
    const { feed, question, draft, sender } = Permitting.setup({
      expiresInMs: 60_000,
    });
    draft.decide('deny');
    draft.typeNote('Use staging.');

    await sender.send({ question, draft });

    expect(feed.sent).toEqual([
      {
        question,
        answers: [],
        decision: { behavior: 'deny', note: 'Use staging.' },
      },
    ]);
  });
});

describe('FeedQuestionSender on a permission ask that cannot go', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(Permitting.NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('never sends a permission ask without a decision', async () => {
    const { feed, closings, question, draft, sender } = Permitting.setup({
      expiresInMs: 60_000,
    });

    await sender.send({ question, draft });

    expect(feed.sent).toEqual([]);
    expect(draft.sendState).toBe('idle');
    expect(closings.sent.size).toBe(0);
  });

  it('does not ask Mission Control once the ask has expired, and closes the card as withdrawn', async () => {
    const { feed, closings, question, draft, sender } = Permitting.setup({
      expiresInMs: 0,
    });
    draft.decide('allow');

    await sender.send({ question, draft });

    expect(feed.sent).toEqual([]);
    expect(closings.closed).toEqual([question.ask.questionId]);
    expect(closings.closedStates).toEqual([
      { outcome: 'withdrawn', answeredIn: null },
    ]);
    expect(closings.sent.size).toBe(0);
  });

  it('records a 409 from Mission Control as the close it describes', async () => {
    const { feed, closings, question, draft, sender } = Permitting.setup({
      expiresInMs: 5000,
    });
    feed.failure = new QuestionClosedAnswerError({
      closed: { outcome: 'withdrawn', answeredIn: null },
    });
    draft.decide('allow');

    await sender.send({ question, draft });

    expect(closings.closed).toEqual([question.ask.questionId]);
    expect(draft.sendState).toBe('idle');
  });

  it('keeps the decision for Retry when the send fails', async () => {
    const { feed, question, draft, sender } = Permitting.setup({
      expiresInMs: 60_000,
    });
    feed.failure = new Error('offline');
    draft.decide('allow');

    await sender.send({ question, draft });
    expect(draft.sendState).toBe('failed');
    expect(draft.decision).toEqual({ behavior: 'allow' });

    feed.failure = null;
    await sender.send({ question, draft });

    expect(feed.sent.map((sent) => sent.decision)).toEqual([
      { behavior: 'allow' },
      { behavior: 'allow' },
    ]);
  });
});
