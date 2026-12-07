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

  it('fills the reply with a proposed note, opening it, and replaces the note it proposed before', () => {
    const { draft } = Drafting.of();

    const first = ArtifactProposals.note({
      draft,
      text: 'Tighten the rows',
      previous: null,
    });
    const second = ArtifactProposals.note({
      draft,
      text: 'Tighter still',
      previous: 'Tighten the rows',
    });

    expect([first, second]).toEqual([true, true]);
    expect(draft.otherOpen(0)).toBe(true);
    expect(draft.answers()).toEqual([{ selected: [], other: 'Tighter still' }]);
  });

  it('leaves text the person typed unchanged', () => {
    const { draft } = Drafting.of();
    draft.toggleOther(0);
    draft.typeOther(0, 'My own words');

    const filled = ArtifactProposals.note({
      draft,
      text: 'Tighten the rows',
      previous: null,
    });

    expect(filled).toBe(false);
    expect(draft.otherText(0)).toBe('My own words');
  });
});

describe('ArtifactProposals variants', () => {
  it('picks the option a variant stands for when “Choose this” proposes it', () => {
    const { ask: asked, draft } = Drafting.of();
    const artifactId = asked.artifacts?.[0]?.artifactId ?? '';

    const proposed = ArtifactProposals.pickVariant({
      ask: asked,
      draft,
      ref: { artifactId, variantKey: 'B' },
    });

    expect(proposed).toBe(true);
    expect(draft.answers()).toEqual([{ selected: ['Grouped by bench'] }]);
  });

  it('changes nothing for a variant no option stands for', () => {
    const { ask: asked, draft } = Drafting.of();
    const artifactId = asked.artifacts?.[0]?.artifactId ?? '';

    const proposed = ArtifactProposals.pickVariant({
      ask: asked,
      draft,
      ref: { artifactId, variantKey: 'Z' },
    });

    expect(proposed).toBe(false);
    expect(draft.picked(0)).toEqual([]);
  });
});
