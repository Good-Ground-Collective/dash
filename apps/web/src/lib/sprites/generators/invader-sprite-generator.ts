import { SeededRandom } from '#lib/sprites/seeded-random.ts';
import type { SpriteGenerator } from '#lib/sprites/generators/sprite-generator.ts';
import { SpriteGrid } from '#lib/sprites/grid/sprite-grid.ts';
import { SpriteHalf, spriteHalfWidth } from '#lib/sprites/grid/sprite-half.ts';

const columnDensity = [0.2, 0.45, 0.6, 0.65, 0.7, 0.75, 0.8] as const;
const firstRow = 1;
const lastRow = 12;
const spineFirstRow = 5;
const spineLastRow = 8;

/** Scatters symmetric noise across the sprite, denser toward the middle, and keeps a spine down the centre so it always reads as one creature. Invaders are eyeless noise, so a working invader only bobs and does not blink. */
export class InvaderSpriteGenerator implements SpriteGenerator {
  generate(seed: number): SpriteGrid {
    const random = new SeededRandom(seed);
    const half = new SpriteHalf();

    for (let row = firstRow; row <= lastRow; row += 1) {
      columnDensity.forEach((density, column) => {
        if (random.chance(density)) {
          half.set({ row, column, cell: 'body' });
        }
      });
    }

    for (let row = spineFirstRow; row <= spineLastRow; row += 1) {
      half.set({ row, column: spriteHalfWidth - 1, cell: 'body' });
    }

    return SpriteGrid.mirrored(half.rows);
  }
}
