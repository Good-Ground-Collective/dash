import type { SpriteCell } from '#lib/sprites/grid/sprite-cell.ts';

const marks = new Map<string, SpriteCell>([
  ['#', 'body'],
  ['e', 'eye'],
  ['m', 'mouth'],
]);

export const spriteHalfWidth = 7;
export const spriteHalfHeight = 14;

/** The seven leftmost columns of a sprite, which the sprite's right half mirrors. */
export class SpriteHalf {
  readonly rows: SpriteCell[][];

  constructor() {
    this.rows = Array.from({ length: spriteHalfHeight }, () =>
      Array.from({ length: spriteHalfWidth }, (): SpriteCell => 'empty'),
    );
  }

  set(props: { row: number; column: number; cell: SpriteCell }): void {
    const row = this.rows[props.row];
    if (row !== undefined && props.column >= 0 && props.column < row.length) {
      row[props.column] = props.cell;
    }
  }

  /**
   * Draws a part from rows of text: `#` body, `e` eye, `m` mouth, anything else leaves what is already there.
   * `row` and `column` place the part's top-left corner.
   */
  stamp(props: { part: readonly string[]; row: number; column: number }): void {
    props.part.forEach((line, lineIndex) => {
      [...line].forEach((mark, markIndex) => {
        const cell = marks.get(mark);
        if (cell !== undefined) {
          this.set({
            row: props.row + lineIndex,
            column: props.column + markIndex,
            cell,
          });
        }
      });
    });
  }
}
