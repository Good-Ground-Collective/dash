import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeEventSource } from '#lib/live/__tests__/support/fake-event-source.ts';
import { BrowserLiveEventStream } from '#lib/live/browser-live-event-stream.ts';
import { LiveQuestionClosings } from '#lib/questions/answering/closing/live-question-closings.ts';
import { QuestionDeckSvelte } from '#lib/questions/answering/question-deck.svelte.ts';
import { Asking } from '#lib/questions/answering/__tests__/support/asking.ts';

const first = Asking.card({
  itemId: 'aaaaaaaa-0000-4000-8000-000000000001',
  questionId: 'c0000000-0000-4000-8000-000000000001',
});
const second = Asking.card({
  itemId: 'aaaaaaaa-0000-4000-8000-000000000002',
  questionId: 'c0000000-0000-4000-8000-000000000002',
});
const third = Asking.card({
  itemId: 'aaaaaaaa-0000-4000-8000-000000000003',
  questionId: 'c0000000-0000-4000-8000-000000000003',
});

const permission = Asking.permission({
  itemId: 'aaaaaaaa-0000-4000-8000-000000000004',
  questionId: 'c0000000-0000-4000-8000-000000000004',
  expiresAt: new Date('2030-01-01'),
});

class Deck {
  static ids(deck: QuestionDeckSvelte): string[] {
    return deck.cards.map((card) => card.ask.questionId.slice(-1));
  }

  static started() {
    const closings = new LiveQuestionClosings({
      stream: new BrowserLiveEventStream({
        baseUrl: 'https://api.example.test',
      }),
    });
    closings.start();
    return { closings, deck: new QuestionDeckSvelte({ closings }) };
  }

  static closeInTerminal(question: typeof first): void {
    FakeEventSource.latest().send({
      type: 'question.closed',
      data: JSON.stringify({
        questionId: question.ask.questionId,
        sessionId: question.item.sessionId,
        needsYouItemId: question.item.id,
        outcome: 'answered',
        answeredIn: 'terminal',
        reason: null,
      }),
    });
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

describe('QuestionDeckSvelte', () => {
  it('shows the open questions in the order given', () => {
    const { deck } = Deck.started();

    deck.observe([second, first]);

    expect(Deck.ids(deck)).toEqual(['2', '1']);
  });

  it('drops a question this tab answered as soon as it leaves the list', () => {
    const { closings, deck } = Deck.started();
    deck.observe([first, second]);
    closings.markSent(first.ask.questionId);

    deck.observe([second]);

    expect(Deck.ids(deck)).toEqual(['2']);
  });

  it('holds a question that left the list for a moment, then drops it when nothing closed it', () => {
    const { deck } = Deck.started();
    deck.observe([first, second]);

    deck.observe([second]);
    expect(Deck.ids(deck)).toEqual(['1', '2']);

    vi.advanceTimersByTime(1500);
    deck.observe([second]);
    expect(Deck.ids(deck)).toEqual(['2']);
  });

  it('keeps a question that closed just after it left the list in its place for four seconds, then drops it', () => {
    const { deck } = Deck.started();
    deck.observe([first, second, third]);

    deck.observe([first, third]);
    Deck.closeInTerminal(second);
    deck.observe([first, third]);
    vi.advanceTimersByTime(1500);
    deck.observe([first, third]);
    expect(Deck.ids(deck)).toEqual(['1', '2', '3']);

    vi.advanceTimersByTime(2500);
    deck.observe([first, third]);
    expect(Deck.ids(deck)).toEqual(['1', '3']);
  });

  it('drops a closed question that is still listed once its four seconds are over', () => {
    const { deck } = Deck.started();
    deck.observe([first, second]);
    Deck.closeInTerminal(first);

    vi.advanceTimersByTime(4000);
    deck.observe([first, second]);

    expect(Deck.ids(deck)).toEqual(['2']);
  });
});

describe('QuestionDeckSvelte pending sends and drafts', () => {
  it('releases a failed draft once its question closes, so the card leaves after its four seconds', () => {
    const { deck } = Deck.started();
    deck.observe([first, second]);
    deck.draftOf(first).beginSend();
    deck.draftOf(first).failSend();

    Deck.closeInTerminal(first);
    deck.observe([second]);
    expect(Deck.ids(deck)).toEqual(['1', '2']);

    vi.advanceTimersByTime(4000);
    deck.observe([second]);
    expect(Deck.ids(deck)).toEqual(['2']);
  });

  it('never drops a question whose send is on its way or waiting on Retry', () => {
    const { deck } = Deck.started();
    deck.observe([first, second]);
    deck.draftOf(first).beginSend();
    deck.draftOf(first).failSend();

    deck.observe([second]);
    expect(Deck.ids(deck)).toEqual(['1', '2']);

    deck.draftOf(first).endSend();
    deck.observe([second]);
    vi.advanceTimersByTime(1500);
    deck.observe([second]);
    expect(Deck.ids(deck)).toEqual(['2']);
  });

  it('keeps a draft while its card is in the stack and forgets it after', () => {
    const { deck } = Deck.started();
    deck.observe([first, second]);
    const draft = deck.draftOf(first);
    draft.pick(0, 1);

    deck.observe([second, first]);
    expect(deck.draftOf(first)).toBe(draft);

    deck.observe([second]);
    vi.advanceTimersByTime(1500);
    deck.observe([second]);
    expect(deck.draftOf(first)).not.toBe(draft);
  });
});

describe('QuestionDeckSvelte pinned card', () => {
  it('keeps an untouched card on show when it leaves the list, however long it takes', () => {
    const { deck } = Deck.started();
    deck.observe([first, second]);
    deck.pin(first.ask.questionId);

    deck.observe([second]);
    vi.advanceTimersByTime(5000);
    deck.observe([second]);

    expect(Deck.ids(deck)).toEqual(['1', '2']);
  });

  it('keeps the card, with its pick, in place when it closes and when another question arrives', () => {
    const { closings, deck } = Deck.started();
    deck.observe([first, second]);
    deck.pin(first.ask.questionId);
    deck.draftOf(first).pick(0, 1);

    Deck.closeInTerminal(first);
    deck.observe([third, second]);
    vi.advanceTimersByTime(5000);
    deck.observe([third, second]);

    expect(Deck.ids(deck)).toEqual(['1', '3', '2']);
    expect(closings.closing(first.ask.questionId)?.leaving).toBe(true);
    expect(deck.draftOf(first).picked(0)).toEqual([1]);
  });

  it('keeps a closed card that is still in the list once its few seconds are over', () => {
    const { deck } = Deck.started();
    deck.observe([first, second]);
    deck.pin(first.ask.questionId);

    Deck.closeInTerminal(first);
    vi.advanceTimersByTime(5000);
    deck.observe([first, second]);

    expect(Deck.ids(deck)).toEqual(['1', '2']);
  });

  it('lets a card go once this tab has sent its answer, though it is still pinned', () => {
    const { closings, deck } = Deck.started();
    deck.observe([first, second]);
    deck.pin(first.ask.questionId);
    deck.draftOf(first).pick(0, 1);
    closings.markSent(first.ask.questionId);

    deck.observe([second]);

    expect(Deck.ids(deck)).toEqual(['2']);
  });
});

describe('QuestionDeckSvelte released card memory', () => {
  it('keeps a moved-on card hidden if its question comes back closed, within its closing seconds or after', () => {
    const { deck } = Deck.started();
    deck.observe([first, second]);
    deck.pin(first.ask.questionId);
    Deck.closeInTerminal(first);
    deck.observe([second]);
    deck.pin(second.ask.questionId);
    expect(Deck.ids(deck)).toEqual(['2']);

    deck.observe([first, second]);
    expect(Deck.ids(deck)).toEqual(['2']);

    vi.advanceTimersByTime(4000);
    deck.observe([second]);
    deck.observe([first, second]);
    expect(Deck.ids(deck)).toEqual(['2']);
  });

  it('forgets a released card once it is unlisted with no closing, so it shows again if it comes back', () => {
    const { deck } = Deck.started();
    deck.observe([first, second]);
    deck.pin(first.ask.questionId);
    deck.observe([second]);
    deck.pin(second.ask.questionId);
    expect(Deck.ids(deck)).toEqual(['2']);

    deck.observe([first, second]);

    expect(Deck.ids(deck)).toEqual(['1', '2']);
  });

  it('keeps a released closed card hidden while it is still in the live list', () => {
    const { deck } = Deck.started();
    deck.observe([first, second]);
    deck.pin(first.ask.questionId);
    Deck.closeInTerminal(first);
    deck.pin(second.ask.questionId);

    deck.observe([first, second]);
    expect(Deck.ids(deck)).toEqual(['2']);

    deck.observe([first, second]);
    expect(Deck.ids(deck)).toEqual(['2']);
  });
});

describe('QuestionDeckSvelte pinned card release', () => {
  it('lets a closed card leave at once when the pin moves to another card', () => {
    const { deck } = Deck.started();
    deck.observe([first, second]);
    deck.pin(first.ask.questionId);
    Deck.closeInTerminal(first);
    deck.observe([second]);
    expect(Deck.ids(deck)).toEqual(['1', '2']);

    deck.pin(second.ask.questionId);

    expect(Deck.ids(deck)).toEqual(['2']);
  });

  it('lets a card that left the list leave at once when the pin is cleared', () => {
    const { deck } = Deck.started();
    deck.observe([first, second]);
    deck.pin(first.ask.questionId);
    deck.observe([second]);

    deck.pin(null);

    expect(Deck.ids(deck)).toEqual(['2']);
  });

  it('keeps a card that is still open when the pin moves on', () => {
    const { deck } = Deck.started();
    deck.observe([first, second]);
    deck.pin(first.ask.questionId);

    deck.pin(second.ask.questionId);

    expect(Deck.ids(deck)).toEqual(['1', '2']);
  });

  it('keeps a card whose send is waiting on Retry when the pin moves on', () => {
    const { deck } = Deck.started();
    deck.observe([first, second]);
    deck.pin(first.ask.questionId);
    deck.draftOf(first).beginSend();
    deck.draftOf(first).failSend();
    deck.observe([second]);

    deck.pin(second.ask.questionId);

    expect(Deck.ids(deck)).toEqual(['1', '2']);
  });

  it('holds a permission ask and a question side by side, each with its own draft', () => {
    const { deck } = Deck.started();

    deck.observe([permission, first]);

    expect(Deck.ids(deck)).toEqual(['4', '1']);
    expect(deck.draftOf(permission)).not.toBe(deck.draftOf(first));
    deck.draftOf(permission).decide('allow');
    expect(deck.draftOf(first).decision).toBeNull();
  });

  it('keeps the permission ask on show when another ask arrives ahead of it', () => {
    const { deck } = Deck.started();
    deck.observe([permission]);
    deck.pin(permission.ask.questionId);

    deck.observe([first, permission]);
    Deck.closeInTerminal(permission);
    deck.observe([first]);

    expect(Deck.ids(deck)).toEqual(['1', '4']);
    expect(deck.draftOf(permission).decision).toBeNull();
  });
});
