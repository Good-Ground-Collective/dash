import { describe, expect, it } from 'vitest';
import type { ChatQuestion } from '#lib/api/tasks/task-chat-contracts.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import { NeedsYouItemKinds } from '#lib/needs-you/needs-you-item-kinds.ts';
import { ChatDecisions } from '#lib/tasks/chat/decisions/chat-decisions.ts';

const older = 'c0000000-0000-4000-8000-000000000001';
const newer = 'c0000000-0000-4000-8000-000000000002';

class Asked {
  static question(
    questionId: string,
    changes: Partial<ChatQuestion> = {},
  ): ChatQuestion {
    return {
      questionId,
      askedAt: '2026-12-06T09:00:00Z',
      status: 'open',
      header: 'Layout',
      text: 'Which layout?',
      answer: null,
      ...changes,
    };
  }
}

const cards = NeedsYouItemKinds.openQuestions(
  SampleNeedsYouItems.question({
    id: 'aaaaaaaa-0000-4000-8000-000000000001',
    openedAt: '2026-12-06T09:00:00Z',
    questionIds: [newer, older],
  }),
);
const nothingClosed = { closing: () => null };
const unsettled = { closed: null, sent: null, expired: false };

describe('ChatDecisions.takingKeys', () => {
  it('gives the keys to the newest open question the deck holds', () => {
    expect(
      ChatDecisions.takingKeys({
        questions: [Asked.question(older), Asked.question(newer)],
        cards,
        closings: nothingClosed,
        focused: null,
      }),
    ).toBe(newer);
  });

  it('passes over an answered question and one that just closed', () => {
    const closings = {
      closing: (questionId: string) =>
        questionId === newer
          ? {
              state: { outcome: 'withdrawn' as const, answeredIn: null },
              reason: null,
              leaving: false,
            }
          : null,
    };

    expect(
      ChatDecisions.takingKeys({
        questions: [Asked.question(older), Asked.question(newer)],
        cards,
        closings,
        focused: null,
      }),
    ).toBe(older);
    expect(
      ChatDecisions.takingKeys({
        questions: [
          Asked.question(older, { status: 'answered' }),
          Asked.question(newer),
        ],
        cards,
        closings,
        focused: null,
      }),
    ).toBeNull();
  });

  it('gives the keys to the focused question while it is still open', () => {
    const taking = (questions: ChatQuestion[]) =>
      ChatDecisions.takingKeys({
        questions,
        cards,
        closings: nothingClosed,
        focused: older,
      });

    expect(taking([Asked.question(older), Asked.question(newer)])).toBe(older);
    expect(
      taking([
        Asked.question(older, { status: 'answered' }),
        Asked.question(newer),
      ]),
    ).toBe(newer);
  });
});

describe('ChatDecisions.outcome', () => {
  it('is nothing while the question is open', () => {
    expect(
      ChatDecisions.outcome({ question: Asked.question(older), ...unsettled }),
    ).toBeNull();
  });

  it('reads the stored answer, labels and free text', () => {
    const question = Asked.question(older, {
      status: 'delivered',
      answer: [{ selected: ['Table'] }, { selected: [], other: 'Both' }],
    });

    expect(ChatDecisions.outcome({ question, ...unsettled })).toBe(
      'Table · “Both”',
    );
  });

  it('reads the answer the closing event carried before the chat is read again', () => {
    expect(
      ChatDecisions.outcome({
        question: Asked.question(older),
        ...unsettled,
        closed: {
          outcome: 'answered',
          answeredIn: 'dash',
          answers: [{ question: 'Which?', selected: ['Cards'] }],
        },
      }),
    ).toBe('Cards');
  });

  it('names how a question with no answer ended', () => {
    const ended = (status: ChatQuestion['status']) =>
      ChatDecisions.outcome({
        question: Asked.question(older, { status }),
        ...unsettled,
      });

    expect(ended('answered')).toBe('Answered');
    expect(ended('withdrawn')).toBe('Withdrawn');
    expect(ended('cancelled')).toBe('Session ended');
    expect(
      ChatDecisions.outcome({
        question: Asked.question(older),
        ...unsettled,
        expired: true,
      }),
    ).toBe('Expired');
  });
});
