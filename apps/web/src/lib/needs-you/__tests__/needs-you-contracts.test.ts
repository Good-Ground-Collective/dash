import { describe, expect, it } from 'vitest';
import { artifactToLookAtNeedsYouItemSchema } from '#lib/needs-you/needs-you-contracts.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import { Wire } from '#lib/needs-you/__tests__/support/wire.ts';

describe('artifactToLookAtNeedsYouItemSchema', () => {
  const card = SampleNeedsYouItems.artifactToLookAt({
    id: 'aaaaaaaa-0000-4000-8000-000000000002',
    openedAt: '2026-11-27T12:05:00.000Z',
  });

  it('reads a card as Mission Control sends it, with real dates', () => {
    const parsed = artifactToLookAtNeedsYouItemSchema.parse(
      JSON.parse(Wire.frame(card)),
    );

    expect(parsed).toEqual(card);
    expect(parsed.openedAt).toEqual(new Date('2026-11-27T12:05:00.000Z'));
  });

  it('reads a card whose thumbnail is not rendered yet', () => {
    const waiting = SampleNeedsYouItems.artifactToLookAt({
      id: card.id,
      openedAt: '2026-11-27T12:05:00.000Z',
      thumbnailUrl: null,
    });

    expect(
      artifactToLookAtNeedsYouItemSchema.parse(JSON.parse(Wire.frame(waiting)))
        .thumbnailUrl,
    ).toBeNull();
  });
});
