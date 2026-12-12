import { describe, expect, it } from 'vitest';
import { DescriptionClamp } from '#lib/objectives/description/description-clamp.ts';

describe('DescriptionClamp.lines', () => {
  const lineHeight = 21;
  const line = (index: number, gap = 0) => ({
    top: index * lineHeight + gap + 3,
    bottom: index * lineHeight + gap + 18,
  });

  it('counts one line per row of text', () => {
    const boxes = [0, 1, 2].map((index) => line(index));

    expect(DescriptionClamp.lines({ boxes, lineHeight })).toHaveLength(3);
  });

  it('merges inline spans of other heights that share a line', () => {
    const boxes = [
      line(0),
      { top: 5, bottom: 17 },
      { top: 2, bottom: 19 },
      line(1),
    ];

    const lines = DescriptionClamp.lines({ boxes, lineHeight });

    expect(lines).toHaveLength(2);
    expect(lines[0]).toEqual({ top: 2, bottom: 19 });
  });

  it('does not count the gap between blocks as a line', () => {
    const boxes = [line(0), line(1, 8), line(2, 8)];

    expect(DescriptionClamp.lines({ boxes, lineHeight })).toHaveLength(3);
  });

  it('orders lines whatever order the boxes arrive in', () => {
    const boxes = [line(2), line(0), line(1)];

    const lines = DescriptionClamp.lines({ boxes, lineHeight });

    expect(lines.map(({ top }) => top)).toEqual([3, 24, 45]);
  });

  it('finds no lines in no boxes', () => {
    expect(DescriptionClamp.lines({ boxes: [], lineHeight })).toEqual([]);
  });
});
