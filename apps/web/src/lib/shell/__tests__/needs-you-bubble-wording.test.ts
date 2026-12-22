import { describe, expect, it } from 'vitest';
import { NeedsYouBubbleWording } from '#lib/shell/needs-you-bubble-wording.ts';

describe('NeedsYouBubbleWording', () => {
  it.each([
    [0, 0, 'Needs you, 0 waiting', { name: 'Needs you', count: '0' }],
    [3, 0, 'Needs you, 3 waiting', { name: 'Needs you', count: '3' }],
    [0, 2, 'Needs you, 2 to look at', { name: null, lookAt: '2 to look at' }],
    [
      3,
      2,
      'Needs you, 3 waiting, 2 to look at',
      { name: 'Needs you', count: '3' },
    ],
  ])(
    'with %i waiting and %i to look at the bubble reads %j and shows %j',
    (count, toLookAt, label, face) => {
      expect(NeedsYouBubbleWording.label({ count, toLookAt })).toBe(label);
      expect(NeedsYouBubbleWording.face({ count, toLookAt })).toEqual(face);
    },
  );

  it('announces what changed without the bubble’s name', () => {
    expect(NeedsYouBubbleWording.summary({ count: 0, toLookAt: 1 })).toBe(
      '1 to look at',
    );
  });
});
