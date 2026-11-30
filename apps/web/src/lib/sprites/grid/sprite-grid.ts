import { z } from 'zod';
import {
  type SpriteCell,
  spriteCellSchema,
} from '#lib/sprites/grid/sprite-cell.ts';

const spriteSize = 14;

export const spriteGridPropsSchema = z.object({
  rows: z
    .array(z.array(spriteCellSchema).length(spriteSize))
    .length(spriteSize)
    .describe('Fourteen rows of fourteen cells, top row first.'),
});

export type SpriteGridProps = z.input<typeof spriteGridPropsSchema>;

/** A 14 by 14 sprite. */
export class SpriteGrid {
  readonly rows: readonly (readonly SpriteCell[])[];

  constructor(props: SpriteGridProps) {
    this.rows = spriteGridPropsSchema.parse(props).rows;
  }

  /** SVG path data that fills every square showing `cell`, one rectangle per horizontal run. */
  pathFor(cell: SpriteCell): string {
    const runs: string[] = [];
    this.rows.forEach((row, y) => {
      let x = 0;
      while (x < row.length) {
        if (row[x] !== cell) {
          x += 1;
          continue;
        }

        const start = x;
        while (row[x] === cell) x += 1;
        runs.push(`M${start} ${y}h${x - start}v1h${start - x}z`);
      }
    });
    return runs.join('');
  }

  /** How many squares show `cell`. */
  count(cell: SpriteCell): number {
    return this.rows.flat().filter((shown) => shown === cell).length;
  }

  /** Whether the left half reflects the right half, as every sprite does. */
  isMirrored(): boolean {
    return this.rows.every((row) =>
      row.every((cell, column) => cell === row[row.length - 1 - column]),
    );
  }

  /** A grid whose right half mirrors `leftHalf`, the seven leftmost columns of each row. */
  static mirrored(leftHalf: readonly (readonly SpriteCell[])[]): SpriteGrid {
    return new SpriteGrid({
      rows: leftHalf.map((row) => [...row, ...[...row].reverse()]),
    });
  }
}
