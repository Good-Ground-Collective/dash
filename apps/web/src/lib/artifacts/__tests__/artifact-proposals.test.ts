import { describe, expect, it } from 'vitest';
import { ArtifactProposals } from '#lib/artifacts/artifact-proposals.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import { QuestionDraftSvelte } from '#lib/questions/answering/draft/question-draft.svelte.ts';

const [ask] = SampleNeedsYouItems.questionWithArtifacts({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-12-04T11:56:00.000Z',
}).asks;

class Drafting {
  static of() {
    if (ask === undefined) throw new Error('The sample item asks a question');
    return { ask, draft: new QuestionDraftSvelte({ ask }) };
  }
}

describe('ArtifactProposals', () => {
  it('picks the option a proposed label names, and only picks', () => {
    const { ask: asked, draft } = Drafting.of();

    const known = ArtifactProposals.pick({
      ask: asked,
      draft,
      optionLabel: 'Grouped by bench',
    });

    expect(known).toBe(true);
    expect(draft.answers()).toEqual([{ selected: ['Grouped by bench'] }]);
  });

  it('keeps a pick that is already made when the artifact proposes it again', () => {
    const { ask: asked, draft } = Drafting.of();
    draft.pick(0, 1);

    ArtifactProposals.pick({
      ask: asked,
      draft,
      optionLabel: 'Grouped by bench',
    });

    expect(draft.picked(0)).toEqual([1]);
  });

  it('changes nothing for a label the question has no option for', () => {
    const { ask: asked, draft } = Drafting.of();

    const known = ArtifactProposals.pick({
      ask: asked,
      draft,
      optionLabel: 'Something else',
    });

    expect(known).toBe(false);
    expect(draft.answers()).toEqual([{ selected: [] }]);
  });

  it('fills the reply with a proposed note, opening it, and replaces an earlier one', () => {
    const { draft } = Drafting.of();

    ArtifactProposals.note({ draft, text: 'Tighten the rows' });
    ArtifactProposals.note({ draft, text: 'Tighter still' });

    expect(draft.otherOpen(0)).toBe(true);
    expect(draft.answers()).toEqual([{ selected: [], other: 'Tighter still' }]);
  });
});
