import { describe, expect, it } from 'vitest';
import { ArtifactVariantChoices } from '#lib/artifacts/artifact-variant-choices.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';

const [ask] = SampleNeedsYouItems.questionWithArtifacts({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-12-04T11:56:00.000Z',
}).asks;
const artifactId = 'd0000000-0000-4000-8000-000000000001';

describe('ArtifactVariantChoices', () => {
  it('finds the option a variant stands for and whether it is recommended', () => {
    if (ask === undefined) throw new Error('The sample item asks a question');

    expect(
      ArtifactVariantChoices.find(ask, { artifactId, variantKey: 'B' }),
    ).toEqual({
      block: 0,
      option: 1,
      recommended: false,
    });
    expect(
      ArtifactVariantChoices.find(ask, { artifactId, variantKey: 'A' })
        ?.recommended,
    ).toBe(true);
    expect(
      ArtifactVariantChoices.find(ask, { artifactId, variantKey: 'Z' }),
    ).toBeNull();
  });

  it('requests the variant of the option picked, else the first variant', () => {
    if (ask === undefined) throw new Error('The sample item asks a question');

    expect(
      ArtifactVariantChoices.requested({ ask, picked: () => [1] }),
    ).toEqual({ artifactId, variantKey: 'B' });
    expect(
      ArtifactVariantChoices.requested({ ask, picked: () => [2] }),
    ).toEqual({ artifactId, variantKey: 'A' });
    expect(ArtifactVariantChoices.requested({ ask, picked: () => [] })).toEqual(
      { artifactId, variantKey: 'A' },
    );
  });

  it('requests nothing when the question has no artifact', () => {
    const plain = SampleNeedsYouItems.question({
      id: 'aaaaaaaa-0000-4000-8000-000000000002',
      openedAt: '2026-12-04T11:56:00.000Z',
    }).asks[0];
    if (plain === undefined) throw new Error('The sample item asks a question');

    expect(
      ArtifactVariantChoices.requested({ ask: plain, picked: () => [0] }),
    ).toBeNull();
  });
});

class MixedWidths {
  static readonly WIDE_ID = 'd0000000-0000-4000-8000-0000000000aa';

  static ask(wideFirst: boolean) {
    if (ask === undefined) throw new Error('The sample item asks a question');
    const [compact] = ask.artifacts ?? [];
    if (compact === undefined)
      throw new Error('The sample ask has an artifact');
    const wide = {
      ...compact,
      artifactId: MixedWidths.WIDE_ID,
      widths: ['wide' as const],
      variants: compact.variants.map((variant) => ({
        ...variant,
        key: `W${variant.key}`,
      })),
    };
    const question = ask.questions[0];
    if (question === undefined)
      throw new Error('The sample ask has a question');
    return {
      ...ask,
      artifacts: wideFirst ? [wide, compact] : [compact, wide],
      questions: [
        {
          ...question,
          options: [
            ...question.options,
            {
              label: 'Wide one',
              variant: { artifactId: wide.artifactId, key: 'WA' },
            },
          ],
        },
      ],
    };
  }
}

describe('ArtifactVariantChoices.requested for an ask with a wide-only artifact', () => {
  const wideOption = 3;

  it('on a phone falls back to the compact artifact when the pick is a wide-only variant', () => {
    expect(
      ArtifactVariantChoices.requested({
        ask: MixedWidths.ask(true),
        picked: () => [wideOption - 1],
        phone: true,
      }),
    ).toEqual({ artifactId, variantKey: 'A' });
  });

  it('on a phone skips a wide-only artifact that comes first when nothing is picked', () => {
    expect(
      ArtifactVariantChoices.requested({
        ask: MixedWidths.ask(true),
        picked: () => [],
        phone: true,
      }),
    ).toEqual({ artifactId, variantKey: 'A' });
  });

  it('on a phone still honours a pick on the compact artifact', () => {
    expect(
      ArtifactVariantChoices.requested({
        ask: MixedWidths.ask(true),
        picked: () => [1],
        phone: true,
      }),
    ).toEqual({ artifactId, variantKey: 'B' });
  });

  it('on a desktop screen is unchanged: the pick, else the first artifact', () => {
    expect(
      ArtifactVariantChoices.requested({
        ask: MixedWidths.ask(true),
        picked: () => [wideOption - 1],
      }),
    ).toEqual({ artifactId: MixedWidths.WIDE_ID, variantKey: 'WA' });
    expect(
      ArtifactVariantChoices.requested({
        ask: MixedWidths.ask(true),
        picked: () => [],
      }),
    ).toEqual({ artifactId: MixedWidths.WIDE_ID, variantKey: 'WA' });
  });
});

describe('ArtifactVariantChoices.requested for a linked artifact', () => {
  const emptyId = 'd0000000-0000-4000-8000-0000000000ee';

  function ask(wideFirst: boolean) {
    const mixed = MixedWidths.ask(wideFirst);
    const [compact] = mixed.artifacts.filter(
      (artifact) => artifact.artifactId === artifactId,
    );
    if (compact === undefined) throw new Error('The ask has a compact one');
    return {
      ...mixed,
      artifacts: [
        ...mixed.artifacts,
        { ...compact, artifactId: emptyId, variants: [] },
      ],
    };
  }

  it('opens the linked artifact on a desktop screen and on a phone', () => {
    for (const phone of [false, true]) {
      expect(
        ArtifactVariantChoices.requested({
          ask: MixedWidths.ask(false),
          picked: () => [],
          phone,
          artifactId: phone ? artifactId : MixedWidths.WIDE_ID,
        }),
      ).toEqual(
        phone
          ? { artifactId, variantKey: 'A' }
          : { artifactId: MixedWidths.WIDE_ID, variantKey: 'WA' },
      );
    }
  });

  it('lets a picked variant win over the link', () => {
    expect(
      ArtifactVariantChoices.requested({
        ask: MixedWidths.ask(true),
        picked: () => [1],
        phone: true,
        artifactId: MixedWidths.WIDE_ID,
      }),
    ).toEqual({ artifactId, variantKey: 'B' });
  });

  it('falls back to the first fitting artifact when the link is unknown, empty or wide-only on a phone', () => {
    for (const linked of [
      'd0000000-0000-4000-8000-0000000000ff',
      emptyId,
      MixedWidths.WIDE_ID,
      null,
    ]) {
      expect(
        ArtifactVariantChoices.requested({
          ask: ask(true),
          picked: () => [],
          phone: true,
          artifactId: linked,
        }),
      ).toEqual({ artifactId, variantKey: 'A' });
    }
  });
});
