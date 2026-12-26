import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { ArtifactSheetWording } from '#lib/artifacts/artifact-sheet-wording.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import { NeedsYouItemKinds } from '#lib/needs-you/needs-you-item-kinds.ts';
import { QuestionDraftSvelte } from '#lib/questions/answering/draft/question-draft.svelte.ts';
import { QuestionWording } from '#lib/questions/question-wording.ts';
import { MissingStudioSampleError } from '#lib/artifacts-ui/studio/__tests__/support/missing-studio-sample-error.ts';
import StudioRail from '#lib/artifacts-ui/studio/StudioRail.svelte';

const cards = NeedsYouItemKinds.openQuestions(
  SampleNeedsYouItems.question({
    id: 'aaaaaaaa-0000-4000-8000-000000000001',
    openedAt: '2026-12-06T09:00:00Z',
    questions: ['Layout', 'Banner'].map((header) => ({
      question: `Which ${header.toLowerCase()}?`,
      header,
      multiSelect: false,
      options: [{ label: 'Keep' }, { label: 'Change' }],
    })),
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

  static rail(props: { inDialog: boolean; proposal: 'pick' | 'note' }): string {
    return render(StudioRail, {
      props: {
        ...props,
        card: card!,
        draft: new QuestionDraftSvelte({ ask: card!.ask }),
        closing: null,
        threads: [],
        commentsUnreadable: false,
        posting: false,
        noteFailed: false,
        focusedNumber: null,
        focusTick: 0,
        onselectthread: Drawing.ignore,
        onsee: Drawing.ignore,
        onresolve: Drawing.ignore,
        resolving: new Set<string>(),
        resolveFailed: new Set<string>(),
        onpostnote: async () => true,
        onsend: Drawing.ignore,
        onlater: Drawing.ignore,
      },
    }).body;
  }
}

describe('StudioRail after a frame proposes', () => {
  const lines = {
    pick: ArtifactSheetWording.proposedPick(QuestionWording.agent(card)),
    note: ArtifactSheetWording.proposedNote(QuestionWording.agent(card)),
  };

  it.each(['pick', 'note'] as const)(
    'says nothing about Send for a proposed %s in a dialog',
    (proposal) => {
      const html = Drawing.rail({ inDialog: true, proposal });

      expect(
        html,
        `Got a rail mentioning Send for a ${proposal}, wanted no such line.`,
      ).not.toContain('until you press Send');
    },
  );

  it.each(['pick', 'note'] as const)(
    'says a proposed %s waits for Send on Studio’s own page',
    (proposal) => {
      const html = Drawing.rail({ inDialog: false, proposal });

      expect(
        html,
        `Got a rail without the ${proposal} line, wanted “${lines[proposal]}”.`,
      ).toContain(lines[proposal]);
    },
  );
});
