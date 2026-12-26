import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import {
  NeedsYouItemKinds,
  type OpenQuestion,
} from '#lib/needs-you/needs-you-item-kinds.ts';
import type { MissionDecision } from '#lib/objectives/mission-chat/mission-decisions.ts';
import MissionDecisionsHarness from '#lib/objectives-ui/__tests__/support/MissionDecisionsHarness.svelte';

const item = {
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-12-06T09:00:00Z',
};

class Drawing {
  static decision(card: OpenQuestion | undefined): MissionDecision {
    if (card === undefined) throw new MissingSampleError();
    return {
      questionId: card.ask.questionId,
      askedAt: card.ask.openedAt,
      header: card.ask.questions[0]?.header ?? '',
      text: card.ask.questions[0]?.question ?? null,
      card,
    };
  }

  static panel(decisions: MissionDecision[]): string {
    return render(MissionDecisionsHarness, { props: { decisions } }).body;
  }
}

class MissingSampleError extends Error {
  override name = 'MissingSampleError';
}

describe('MissionDecisionsPanel', () => {
  it('is collapsed to its heading and a count of 0 when nothing waits', () => {
    const html = Drawing.panel([]);

    expect(html).toContain('Decisions');
    expect(html).toMatch(/>0<\/span>/u);
    expect(html).not.toMatch(/<details[^>]*\sopen/u);
    expect(html).not.toContain('<li');
  });

  it('is open with each question’s text, then its header and Answer', () => {
    const [card] = NeedsYouItemKinds.openQuestions(
      SampleNeedsYouItems.question(item),
    );

    const html = Drawing.panel([Drawing.decision(card)]);

    expect(html).toMatch(/<details[^>]*\sopen/u);
    expect(html).toMatch(
      /Which layout\?[\s\S]*data-part="mission-decision-meta"[\s\S]*>Layout<[\s\S]*<button[\s\S]*Answer/u,
    );
  });

  it('offers Open for a question that carries an artifact', () => {
    const [card] = NeedsYouItemKinds.openQuestions(
      SampleNeedsYouItems.questionWithArtifacts(item),
    );

    const html = Drawing.panel([Drawing.decision(card)]);

    expect(html).toMatch(/<button[^>]*>(?:<!--[^>]*-->|\s)*Open/u);
    expect(html).not.toMatch(/<button[^>]*>(?:<!--[^>]*-->|\s)*Answer/u);
  });
});
