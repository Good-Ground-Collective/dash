import { MarkdownFence } from '#src/bodies/markdown/markdown-fence.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';

const blockStart =
  /^ {0,3}(?:#{1,6}(?:\s|$)|[-*+](?:\s|$)|\d+[.)](?:\s|$)|(?:`{3,}|~{3,})|<)/;

/** What the block editors that rewrite a list in place share: which existing item an edited item becomes, and where an item's own lines end. */
export interface ListEditPlanner {
  plan(existing: string[], wanted: string[]): (number | undefined)[];
  continuationEnd(lines: string[], start: number): number;
}

export class IndentationListEditPlanner implements ListEditPlanner {
  /** For each existing item, the index of the edited item it becomes, or `undefined` when it is dropped. When the list is shorter, items match by text first, so an unchanged item keeps its line and continuation, and only reworded items match by position. */
  plan(existing: string[], wanted: string[]): (number | undefined)[] {
    const positional = existing.map((_item, position) =>
      position < wanted.length ? position : undefined,
    );

    if (wanted.length >= existing.length) return positional;

    const anchors: [number, number][] = [];
    let from = 0;

    wanted.forEach((text, target) => {
      const found = existing.findIndex(
        (current, position) => position >= from && current === text,
      );

      if (found === -1) return;

      anchors.push([found, target]);
      from = found + 1;
    });

    const plan: (number | undefined)[] = existing.map(() => undefined);
    const bounds: [number, number][] = [
      ...anchors,
      [existing.length, wanted.length],
    ];
    let previous: [number, number] = [-1, -1];

    for (const [found, target] of bounds) {
      const gapExisting = found - previous[0] - 1;
      const gapWanted = target - previous[1] - 1;

      if (gapWanted > gapExisting) return positional;

      for (let offset = 0; offset < gapWanted; offset += 1) {
        plan[previous[0] + 1 + offset] = previous[1] + 1 + offset;
      }

      if (found < existing.length) plan[found] = target;

      previous = [found, target];
    }

    return plan;
  }

  /** The index of the last line that belongs to the item at `start`: the lines indented deeper than the item's own marker, the lazy lines and everything inside a fence opened there, with the blank lines between them but none after the last. */
  continuationEnd(lines: string[], start: number): number {
    const fence = new MarkdownFence();
    const marker = this.indentOf(MarkdownLines.content(lines[start] ?? ''));
    let end = start;

    for (let index = start + 1; index < lines.length; index += 1) {
      const content = MarkdownLines.content(lines[index] ?? '');

      if (!fence.open) {
        if (content.trim() === '') continue;

        const indented = this.indentOf(content) > marker;

        if (!indented && (blockStart.test(content) || index > end + 1)) break;
      }

      fence.consume(content);
      end = index;
    }

    return end;
  }

  private indentOf(content: string): number {
    let width = 0;

    for (const character of content) {
      if (character === ' ') width += 1;
      else if (character === '\t') width += 4 - (width % 4);
      else break;
    }

    return width;
  }
}

export const listEditPlanner: ListEditPlanner =
  new IndentationListEditPlanner();
