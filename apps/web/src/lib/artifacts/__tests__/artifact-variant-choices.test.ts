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
