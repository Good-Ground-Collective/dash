import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { ChatQuestion } from '#lib/api/tasks/task-chat-contracts.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import {
  NeedsYouItemKinds,
  type OpenQuestion,
} from '#lib/needs-you/needs-you-item-kinds.ts';
import { LiveQuestionClosings } from '#lib/questions/answering/closing/live-question-closings.ts';
import ChatDecisionHarness from '#lib/tasks-ui/chat-decisions/__tests__/support/ChatDecisionHarness.svelte';

const questionId = 'c0000000-0000-4000-8000-000000000001';
const open: ChatQuestion = {
  questionId,
  askedAt: '2026-12-06T09:00:00Z',
  status: 'open',
  header: 'Layout',
  text: 'Which layout?',
  answer: null,
};
const cards = NeedsYouItemKinds.openQuestions(
  SampleNeedsYouItems.question({
    id: 'aaaaaaaa-0000-4000-8000-000000000001',
    openedAt: '2026-12-06T09:00:00Z',
    questionIds: [questionId],
    questions: [
      {
        question: 'Which layout?',
        header: 'Layout',
        multiSelect: false,
        options: [{ label: 'Table' }, { label: 'Cards' }],
        recommended: 'Cards',
      },
    ],
  }),
);

class Drawing {
  static card(
    question: ChatQuestion,
    held: readonly OpenQuestion[] = cards,
  ): string {
    const closings = new LiveQuestionClosings({
      stream: { subscribe: () => () => {} },
    });
    return render(ChatDecisionHarness, {
      props: { question, cards: held, closings },
    }).body;
  }
}

describe('ChatDecisionCard', () => {
  it('shows an open question’s options, the recommended one marked, and Something else…', () => {
    const html = Drawing.card(open);

    expect(html).toContain('data-state="open"');
    expect(html).toContain('Which layout?');
    expect(html).toContain('data-recommended="true"');
    expect(html).toContain('Something else…');
    expect(html).not.toContain('>Later<');
  });

  it('folds an answered question to its header and the answer', () => {
    const html = Drawing.card({
      ...open,
      status: 'answered',
      answer: [{ selected: ['Table'] }],
    });

    expect(html).toContain('data-state="answered"');
    expect(html).toContain('Layout');
    expect(html).toContain('Table');
    expect(html).not.toContain('Which layout?');
  });

  it('shows the header alone for an open question the deck does not hold', () => {
    const html = Drawing.card(open, []);

    expect(html).toContain('Layout');
    expect(html).not.toContain('Which layout?');
    expect(html).not.toContain('data-part="chat-decision-answer"');
  });

  it('shows the thumbnails of a card with an artifact, each opening it', () => {
    const item = SampleNeedsYouItems.questionWithArtifacts({
      id: 'aaaaaaaa-0000-4000-8000-000000000002',
      openedAt: '2026-12-06T09:00:00Z',
    });
    const held = NeedsYouItemKinds.openQuestions(item);

    const html = Drawing.card(
      { ...open, questionId: held[0]?.ask.questionId ?? '' },
      held,
    );

    expect(html).toContain('data-part="question-artifact"');
    expect(html).toContain('aria-label="Open Dense table"');
    expect(html).toContain('data-part="question-open"');
  });
});
