import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import ArtifactCardHarness from '#lib/artifacts/__tests__/support/ArtifactCardHarness.svelte';
import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
import QuestionBlock from '#lib/questions-ui/QuestionBlock.svelte';
import { QuestionDraftSvelte } from '#lib/questions/answering/draft/question-draft.svelte.ts';

const [ask] = SampleNeedsYouItems.questionWithArtifacts({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-12-04T11:56:00.000Z',
}).asks;
const artifacts = ask?.artifacts ?? [];
const options = ask?.questions[0]?.options ?? [];

describe('ArtifactsWording', () => {
  it('counts open comments', () => {
    expect(ArtifactsWording.openComments(0)).toBe('No open comments');
    expect(ArtifactsWording.openComments(1)).toBe('1 open comment');
    expect(ArtifactsWording.openComments(4)).toBe('4 open comments');
  });

  it('names the version with a v', () => {
    expect(ArtifactsWording.version(3)).toBe('v3');
  });

  it('builds the Studio link on the web origin', () => {
    expect(
      ArtifactsWording.studioLink({
        origin: 'https://dash.example.test',
        questionId: 'c0000000-0000-4000-8000-000000000001',
      }),
    ).toBe(
      'https://dash.example.test/questions/c0000000-0000-4000-8000-000000000001',
    );
  });

  it('opens the sheet on a phone only when an artifact fits the compact width', () => {
    const [wideAsk] = SampleNeedsYouItems.questionWithArtifacts({
      id: 'aaaaaaaa-0000-4000-8000-000000000002',
      openedAt: '2026-12-04T11:56:00.000Z',
      wide: true,
    }).asks;
    const wide = wideAsk?.artifacts ?? [];

    expect(ArtifactsWording.opensInSheet({ artifacts, phone: true })).toBe(
      true,
    );
    expect(
      ArtifactsWording.opensInSheet({ artifacts: wide, phone: false }),
    ).toBe(true);
    expect(
      ArtifactsWording.opensInSheet({ artifacts: wide, phone: true }),
    ).toBe(false);
    expect(ArtifactsWording.opensInSheet({ artifacts: [], phone: false })).toBe(
      false,
    );
  });

  it('gives a key only to an option whose variant is on the card', () => {
    const keys = options.map((option) =>
      ArtifactsWording.optionKey({ option, artifacts }),
    );
    const gone = ArtifactsWording.optionKey({
      option: {
        label: 'Gone',
        variant: {
          artifactId: artifacts[0]?.artifactId ?? '',
          key: 'Z',
        },
      },
      artifacts,
    });

    expect(keys).toEqual(['A', 'B', null]);
    expect(gone).toBeNull();
  });
});

class Rendered {
  static card(
    props: {
      sample?: { wide?: boolean; thumbnails?: ('A' | 'B')[] };
      phone?: boolean;
      canOpen?: boolean;
      pick?: number;
    } = {},
  ): string {
    const item = SampleNeedsYouItems.questionWithArtifacts({
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      openedAt: '2026-12-04T11:56:00.000Z',
      ...props.sample,
    });
    const [ask] = item.asks;
    if (ask === undefined) throw new Error('The sample item asks a question');
    const question: OpenQuestion = { item, ask };
    const draft = new QuestionDraftSvelte({ ask });
    if (props.pick !== undefined) draft.pick(0, props.pick);

    return render(ArtifactCardHarness, {
      props: {
        question,
        draft,
        phone: props.phone ?? false,
        canOpen: props.canOpen ?? false,
      },
    }).body;
  }
}

describe('ArtifactThumbnails', () => {
  it('shows the artifact title, version and open comments over one labelled thumbnail per variant', () => {
    const html = Rendered.card();

    expect(html).toContain('Benches layout');
    expect(html).toContain('v3');
    expect(html).toContain('2 open comments');
    expect(html.match(/<img /gu)).toHaveLength(2);
    expect(html).toContain('alt="Preview of Dense table, Benches layout v3"');
    expect(html).toContain(
      'src="https://thumbnails.example.test/t/A-compact.png"',
    );
    expect(html).toContain('loading="lazy"');
    expect(html).toMatch(
      /<figcaption[^>]*>\s*<span class="[^"]*">A<\/span>\s*Dense table/u,
    );
  });

  it('marks the thumbnail of the recommended option as Recommended and no other', () => {
    const html = Rendered.card();

    expect(html.match(/data-part="artifact-badge"/gu)).toHaveLength(1);
    expect(html.split('data-variant="B"')[1]).not.toContain(
      'data-part="artifact-badge"',
    );
  });

  it('shows the variant key on the options linked to a variant and none on the others', () => {
    const html = Rendered.card();

    expect(html.match(/data-part="option-variant-key"/gu)).toHaveLength(2);
    expect(html).toMatch(
      /data-part="option-variant-key">\s*A\s*<\/span>[\s\S]*Dense table/u,
    );
  });

  it('highlights the thumbnail of the option picked and not the other', () => {
    const html = Rendered.card({ pick: 1 });

    expect(html).toMatch(/data-variant="B"\s+data-selected="true"/u);
    expect(html).toMatch(/data-variant="A"\s+data-selected="false"/u);
    expect(html).toContain('aria-label="Choose B: Grouped by bench"');
  });

  it('draws a placeholder, not a broken image, for a variant without a finished render', () => {
    const html = Rendered.card({ sample: { thumbnails: ['A'] } });

    expect(html.match(/<img /gu)).toHaveLength(1);
    expect(html.match(/data-part="thumbnail-missing"/gu)).toHaveLength(1);
    expect(html).toContain('Preview not ready');
  });
});

describe('ArtifactThumbnails when a sheet is drawn', () => {
  it('open the sheet at their variant, named for it, and keep the picked option highlighted', () => {
    const html = Rendered.card({ canOpen: true, pick: 1 });

    expect(html).toContain('aria-label="Open Dense table"');
    expect(html).toContain('aria-label="Open Grouped by bench"');
    expect(html).not.toContain('aria-label="Choose B: Grouped by bench"');
    expect(html).toMatch(/data-variant="B"\s+data-selected="true"/u);
  });

  it('keep picking the option on a phone for a wide-only artifact, which the sheet cannot show', () => {
    const html = Rendered.card({
      canOpen: true,
      phone: true,
      sample: { wide: true },
    });

    expect(html).not.toContain('aria-label="Open Dense table"');
    expect(html).toContain('aria-label="Choose A: Dense table"');
  });

  it('name the button that opens a variant', () => {
    expect(
      ArtifactsWording.openVariant({
        key: 'A',
        label: 'Dense table',
        thumbnails: {},
      }),
    ).toBe('Open Dense table');
  });
});

describe('ArtifactThumbnails on wide-only artifacts and the Open button', () => {
  it('draws the wide render of a wide-only artifact', () => {
    const html = Rendered.card({ sample: { wide: true } });

    expect(html).toContain('t/A-wide.png');
    expect(html).not.toContain('compact.png');
  });

  it('offers Open on desktop beside the answer controls for a wide-only artifact on a phone', () => {
    const html = Rendered.card({ sample: { wide: true }, phone: true });

    expect(html).toContain('t/B-wide.png');
    expect(html).toContain('Open on desktop');
    expect(html).toContain('Other…');
    expect(html).toContain('Send');
    expect(html).not.toContain('data-part="question-open"');
  });

  it('leaves Open on desktop out for a wide-only artifact on a desktop screen and for a phone-width artifact', () => {
    expect(Rendered.card({ sample: { wide: true } })).not.toContain(
      'Open on desktop',
    );
    expect(Rendered.card({ phone: true })).not.toContain('Open on desktop');
  });

  it('keeps Open out until a sheet is drawn, then shows it beside Later', () => {
    expect(Rendered.card()).not.toContain('data-part="question-open"');
    expect(Rendered.card({ canOpen: true })).toMatch(
      /data-part="question-open"[^>]*>\s*Open\s*<svg[\s\S]*Later/u,
    );
  });
});

describe('ArtifactsWording comments', () => {
  it('writes the picker lines, as the status bar says them', () => {
    expect(ArtifactsWording.PICKER_ON).toBe(
      'Picker on: hover to outline, click an element to comment',
    );
    expect(ArtifactsWording.PICKER_ON_PHONE).toBe(
      'Tap an element to comment. Tap Comment again to stop.',
    );
  });

  it('writes the composer’s heading, prompt and destination', () => {
    expect(ArtifactsWording.commentOn('A · Dense table')).toBe(
      'Comment on A · Dense table',
    );
    expect(ArtifactsWording.commentPrompt('juniper')).toBe(
      'What should juniper change here?',
    );
    expect(ArtifactsWording.commentGoes({ agent: 'juniper', version: 3 })).toBe(
      'Goes to juniper with the element and v3',
    );
  });
});

class RenderedBlock {
  static block(props: { single: boolean; hideSingleKey: boolean }): string {
    const item = SampleNeedsYouItems.questionWithArtifacts({
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      openedAt: '2026-12-04T11:56:00.000Z',
    });
    const [ask] = item.asks;
    const question = ask?.questions[0];
    if (ask === undefined || question === undefined) {
      throw new Error('The sample item asks a question');
    }
    const artifacts = (ask.artifacts ?? []).map((artifact) => ({
      ...artifact,
      variants: props.single
        ? artifact.variants.slice(0, 1)
        : artifact.variants,
    }));
    return render(QuestionBlock, {
      props: {
        question,
        index: 0,
        draft: new QuestionDraftSvelte({ ask }),
        locked: false,
        struck: false,
        artifacts,
        hideSingleKey: props.hideSingleKey,
      },
    }).body;
  }

  static keys(props: { single: boolean; hideSingleKey: boolean }): number {
    return (
      RenderedBlock.block(props).match(/data-part="option-variant-key"/gu) ?? []
    ).length;
  }
}

const [blockAsk] = SampleNeedsYouItems.questionWithArtifacts({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-12-04T11:56:00.000Z',
}).asks;
const sampleArtifacts = blockAsk?.artifacts ?? [];
const sampleOptions = blockAsk?.questions[0]?.options ?? [];

describe('ArtifactsWording.comparedOptionKey', () => {
  it('hides the key of an option whose artifact has a single variant', () => {
    const [first] = sampleArtifacts;
    const single =
      first === undefined
        ? []
        : [{ ...first, variants: first.variants.slice(0, 1) }];

    expect(
      sampleOptions.map((option) =>
        ArtifactsWording.comparedOptionKey({ option, artifacts: single }),
      ),
    ).toEqual([null, null, null]);
    expect(
      sampleOptions.map((option) =>
        ArtifactsWording.comparedOptionKey({
          option,
          artifacts: sampleArtifacts,
        }),
      ),
    ).toEqual(['A', 'B', null]);
  });
});

describe('QuestionBlock option key marks', () => {
  it('hides the variant key for a single variant when Studio asks', () => {
    expect(RenderedBlock.keys({ single: true, hideSingleKey: true })).toBe(0);
  });

  it('keeps the variant key on a Needs you card for a single variant', () => {
    expect(RenderedBlock.keys({ single: true, hideSingleKey: false })).toBe(1);
  });

  it('keeps both keys for several variants, in Studio too', () => {
    expect(RenderedBlock.keys({ single: false, hideSingleKey: true })).toBe(2);
  });
});

describe('ArtifactsWording documents', () => {
  it('opens a wide-only document in the phone sheet', () => {
    expect(
      ArtifactsWording.opensInSheet({
        artifacts: [{ kind: 'document', widths: ['wide'] }],
        phone: true,
      }),
    ).toBe(true);
  });
});
