import { describe, expect, it } from 'vitest';
import { NeedsYouBubbleWording } from '#lib/shell/needs-you-bubble-wording.ts';

describe('NeedsYouBubbleWording', () => {
  it.each([
    [0, 0, 'Needs you, 0 waiting', '0'],
    [3, 0, 'Needs you, 3 waiting', '3'],
    [0, 2, 'Needs you, 2 to look at', '2 to look at'],
    [3, 2, 'Needs you, 3 waiting, 2 to look at', '3'],
  ])(
    'with %i waiting and %i to look at the bubble reads %j and shows %j',
    (count, toLookAt, label, chip) => {
      expect(NeedsYouBubbleWording.label({ count, toLookAt })).toBe(label);
      expect(NeedsYouBubbleWording.chip({ count, toLookAt })).toBe(chip);
    },
  );

  it('announces what changed without the bubble’s name', () => {
    expect(NeedsYouBubbleWording.summary({ count: 0, toLookAt: 1 })).toBe(
      '1 to look at',
    );
  });
});
