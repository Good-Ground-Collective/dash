import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { StudioWording } from '#lib/artifacts/studio/studio-wording.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import { NeedsYouItemKinds } from '#lib/needs-you/needs-you-item-kinds.ts';
import { QuestionDraftSvelte } from '#lib/questions/answering/draft/question-draft.svelte.ts';
import { MissingStudioSampleError } from '#lib/artifacts-ui/studio/__tests__/support/missing-studio-sample-error.ts';
import StudioDecisionBar from '#lib/artifacts-ui/studio/StudioDecisionBar.svelte';
import StudioTopBar from '#lib/artifacts-ui/studio/StudioTopBar.svelte';

const cards = NeedsYouItemKinds.openQuestions(
  SampleNeedsYouItems.question({
    id: 'aaaaaaaa-0000-4000-8000-000000000001',
    openedAt: '2026-12-06T09:00:00Z',
    questions: [
      {
        question: 'Is the plan ready?',
        header: 'Review',
        multiSelect: false,
        options: [{ label: 'Approve' }, { label: 'Request changes' }],
        recommended: 'Approve',
      },
    ],
  }),
);
const [card] = cards;
if (card === undefined) {
  throw new MissingStudioSampleError(
    `Got ${cards.length} questions from the sample item, wanted one.`,
  );
}

class Drawing {
  static readonly ignore = (): void => {};

  static bar(props: { picked?: number; closed?: boolean } = {}): string {
    const draft = new QuestionDraftSvelte({ ask: card!.ask });
    if (props.picked !== undefined) draft.pick(0, props.picked);
    return render(StudioDecisionBar, {
      props: {
        card: card!,
        draft,
        closing: props.closed ? StudioWording.sent('juniper') : null,
        onchoose: Drawing.ignore,
        onretry: Drawing.ignore,
        onclose: Drawing.ignore,
      },
    }).body;
  }

  static topBar(backHref: string | null): string {
    return render(StudioTopBar, {
      props: {
        card: card!,
        now: new Date('2026-12-06T09:05:00Z'),
        backHref,
        onback: Drawing.ignore,
        model: null,
        onview: Drawing.ignore,
        onwidth: Drawing.ignore,
        onversion: Drawing.ignore,
        picking: false,
        ontogglepicker: Drawing.ignore,
      },
    }).body;
  }
}

describe('StudioDecisionBar', () => {
  it('is one button per option, the recommended one marked and no Send', () => {
    const html = Drawing.bar();

    expect(html.match(/data-part="studio-decision-option"/gu)).toHaveLength(2);
    expect(html).toContain('data-recommended="true"');
    expect(html).toContain('Approve');
    expect(html).toContain('Request changes');
    expect(html).not.toContain('>Send<');
  });

  it('shows an option picked from a frame as pressed', () => {
    expect(Drawing.bar({ picked: 1 })).toContain('aria-pressed="true"');
    expect(Drawing.bar()).not.toContain('aria-pressed="true"');
  });

  it('says how the question ended once it has closed', () => {
    const html = Drawing.bar({ closed: true });

    expect(html).toContain('Sent to juniper');
    expect(html).not.toContain('studio-decision-option');
  });
});

describe('StudioTopBar in a dialog', () => {
  it('has a Close button and no way back to a page', () => {
    const html = Drawing.topBar(null);

    expect(html).toContain('data-part="studio-close"');
    expect(html).toContain('aria-label="Close"');
    expect(html).not.toContain('href=');
  });

  it('keeps the way back on Studio’s own page', () => {
    const html = Drawing.topBar('/');

    expect(html).toContain('href="/"');
    expect(html).not.toContain('studio-close');
  });
});
