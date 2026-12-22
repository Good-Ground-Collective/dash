import { describe, expect, it } from 'vitest';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import { Asking } from '#lib/questions/answering/__tests__/support/asking.ts';
import { QuestionCardClosingSvelte } from '#lib/questions/answering/closing/question-card-closing.svelte.ts';
import type { QuestionClosings } from '#lib/questions/answering/closing/question-closings.ts';
import { QuestionDraftSvelte } from '#lib/questions/answering/draft/question-draft.svelte.ts';
import type { QuestionDraft } from '#lib/questions/answering/draft/question-draft.ts';

class Closings {
  static of(closed: ReturnType<QuestionClosings['closing']>): QuestionClosings {
    return {
      closing: () => closed,
      markSent: () => undefined,
      sentFromHere: () => false,
      unmarkSent: () => undefined,
      recordClosed: () => undefined,
      start: () => () => undefined,
    };
  }
}

class Drafts {
  static sending(card: OpenQuestion): QuestionDraft {
    const draft = new QuestionDraftSvelte({ ask: card.ask });
    draft.beginSend();
    return draft;
  }
}

describe('QuestionCardClosingSvelte', () => {
  it('is open for a question nobody closed', () => {
    const card = Asking.card();
    const closing = new QuestionCardClosingSvelte({
      card: () => card,
      draft: () => undefined,
      closings: Closings.of(null),
    });

    expect(closing.closing).toBeNull();
    expect(closing.asksPermission).toBe(false);
  });

  it('says where a closed question was answered', () => {
    const card = Asking.card();
    const closing = new QuestionCardClosingSvelte({
      card: () => card,
      draft: () => undefined,
      closings: Closings.of({
        state: { outcome: 'answered', answeredIn: 'terminal' },
        reason: null,
        leaving: false,
      }),
    });

    expect(closing.closing).toMatchObject({
      kind: 'terminal',
      nobodyWaiting: true,
    });
  });

  it('keeps an expired permission ask open to an answer still going out', () => {
    const card = Asking.permission({ expiresAt: new Date(Date.now() - 1000) });
    const settled = new QuestionCardClosingSvelte({
      card: () => card,
      draft: () => undefined,
      closings: Closings.of(null),
    });
    const sending = new QuestionCardClosingSvelte({
      card: () => card,
      draft: () => Drafts.sending(card),
      closings: Closings.of(null),
    });

    expect(settled.asksPermission).toBe(true);
    expect(settled.closing?.line).toContain('Nothing was allowed');
    expect(sending.closing?.kind).toBe('expired');
    expect(sending.closing?.line).not.toContain('Nothing was allowed');
  });

  it('is open for a permission ask that has time left', () => {
    const card = Asking.permission({
      expiresAt: new Date(Date.now() + 60_000),
    });
    const closing = new QuestionCardClosingSvelte({
      card: () => card,
      draft: () => undefined,
      closings: Closings.of(null),
    });

    expect(closing.closing).toBeNull();
  });
});
