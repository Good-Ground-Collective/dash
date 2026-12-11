import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeEventSource } from '#lib/live/__tests__/support/fake-event-source.ts';
import { BrowserLiveEventStream } from '#lib/live/browser-live-event-stream.ts';
import type { QuestionClosedEvent } from '#lib/questions/answering/question-answer-contracts.ts';
import { LiveQuestionClosings } from '#lib/questions/answering/closing/live-question-closings.ts';
import { Asking } from '#lib/questions/answering/__tests__/support/asking.ts';

const questionId = Asking.QUESTION_ID;

class Closing {
  static event(overrides: Partial<QuestionClosedEvent> = {}): string {
    return JSON.stringify({
      questionId,
      sessionId: 'session-1234567890',
      needsYouItemId: 'aaaaaaaa-0000-4000-8000-000000000001',
      outcome: 'answered',
      answeredIn: 'terminal',
      reason: null,
      ...overrides,
    });
  }

  static started(): LiveQuestionClosings {
    const closings = new LiveQuestionClosings({
      stream: new BrowserLiveEventStream({
        baseUrl: 'https://api.example.test',
      }),
    });
    closings.start();
    return closings;
  }
}

beforeEach(() => {
  FakeEventSource.INSTANCES = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('LiveQuestionClosings', () => {
  it('knows nothing of a question that is still open', () => {
    expect(Closing.started().closing(questionId)).toBeNull();
  });

  it('records how a question closed from question.closed, keeping why it was withdrawn', () => {
    const closings = Closing.started();

    FakeEventSource.latest().send({
      type: 'question.closed',
      data: Closing.event({
        outcome: 'withdrawn',
        answeredIn: null,
        reason: 'away-off',
      }),
    });

    expect(closings.closing(questionId)).toEqual({
      state: { outcome: 'withdrawn', answeredIn: null },
      reason: 'away-off',
      closedAt: expect.any(Date),
      leaving: false,
    });
  });

  it('keeps the winning answers of an answer given in Dash', () => {
    const closings = Closing.started();
    const answers = [{ question: 'Which columns?', selected: ['Tool'] }];

    FakeEventSource.latest().send({
      type: 'question.closed',
      data: Closing.event({ answeredIn: 'dash', answers }),
    });

    expect(closings.closing(questionId)?.state).toEqual({
      outcome: 'answered',
      answeredIn: 'dash',
      answers,
    });
  });

  it('marks the question leaving four seconds after it closed', () => {
    const closings = Closing.started();
    FakeEventSource.latest().send({
      type: 'question.closed',
      data: Closing.event(),
    });

    vi.advanceTimersByTime(3999);
    expect(closings.closing(questionId)?.leaving).toBe(false);

    vi.advanceTimersByTime(1);
    expect(closings.closing(questionId)?.leaving).toBe(true);
  });
});

describe('LiveQuestionClosings answers this tab sent', () => {
  it('says nothing of an answer this tab sent itself, as its card already left', () => {
    const closings = Closing.started();
    closings.markSent(questionId);

    FakeEventSource.latest().send({
      type: 'question.closed',
      data: Closing.event({ answeredIn: 'dash' }),
    });

    expect(closings.closing(questionId)).toBeNull();
  });

  it('still tells the card a question this tab tried to answer closed in the terminal', () => {
    const closings = Closing.started();
    closings.markSent(questionId);

    FakeEventSource.latest().send({
      type: 'question.closed',
      data: Closing.event({ answeredIn: 'terminal' }),
    });

    expect(closings.closing(questionId)?.state.answeredIn).toBe('terminal');
  });

  it('hears an answer given in Dash again once the send is taken back', () => {
    const closings = Closing.started();
    closings.markSent(questionId);
    closings.unmarkSent(questionId);

    FakeEventSource.latest().send({
      type: 'question.closed',
      data: Closing.event({ answeredIn: 'dash' }),
    });

    expect(closings.closing(questionId)).not.toBeNull();
  });

  it('keeps the first way a question closed, as the 409 and the event tell the same thing', () => {
    const closings = Closing.started();
    closings.recordClosed({
      questionId,
      state: { outcome: 'answered', answeredIn: 'dash' },
    });

    FakeEventSource.latest().send({
      type: 'question.closed',
      data: Closing.event({ outcome: 'cancelled', answeredIn: null }),
    });

    expect(closings.closing(questionId)?.state.outcome).toBe('answered');
  });

  it('ignores an event that is not a closed question', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const closings = Closing.started();

    FakeEventSource.latest().send({
      type: 'question.closed',
      data: '{"questionId":"x"}',
    });

    expect(closings.closing(questionId)).toBeNull();
  });
});
