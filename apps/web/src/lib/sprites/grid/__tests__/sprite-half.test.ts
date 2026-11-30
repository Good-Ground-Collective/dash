import { describe, expect, it } from 'vitest';
import { SpriteGrid } from '#lib/sprites/grid/sprite-grid.ts';
import { SpriteHalf } from '#lib/sprites/grid/sprite-half.ts';

describe('SpriteHalf', () => {
  it('stamps a part from text and mirrors it into a full grid', () => {
    const half = new SpriteHalf();
    half.stamp({ part: ['.#', 'e#'], row: 0, column: 5 });

    const grid = SpriteGrid.mirrored(half.rows);

    expect(grid.isMirrored()).toBe(true);
    expect(grid.pathFor('body')).toBe('M6 0h2v1h-2zM6 1h2v1h-2z');
    expect(grid.pathFor('eye')).toBe('M5 1h1v1h-1zM8 1h1v1h-1z');
  });

  it('ignores marks that fall outside the half', () => {
    const half = new SpriteHalf();
    half.stamp({ part: ['###'], row: 13, column: 6 });
    half.stamp({ part: ['#'], row: 14, column: 0 });

    expect(SpriteGrid.mirrored(half.rows).count('body')).toBe(2);
  });
});
