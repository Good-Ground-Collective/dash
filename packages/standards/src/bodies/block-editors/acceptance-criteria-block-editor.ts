import {
  checklistItemPattern,
  type CriterionLine,
  layeredBodyViews,
} from '#src/bodies/layered-body/layered-body-views.js';
import { MarkdownFence } from '#src/bodies/markdown/markdown-fence.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';

const blockStart =
  /^ {0,3}(?:#{1,6}(?:\s|$)|[-*+](?:\s|$)|\d+[.)](?:\s|$)|(?:`{3,}|~{3,})|<)/;

export type CriterionEdit = { text: string; done: boolean };

/** Applies an edited checklist to an Acceptance Criteria block. A ticked box changes one character, a reworded item changes its own line, and prose between items stays where it is.
 * A dropped item is removed with its own continuation lines: the indented lines, lazy lines and fenced code that follow it. A nested `- [ ]` line is a criterion of its own, so it stays when its parent is dropped, and a line at the item's own indentation or less, such as a sibling bullet, is never part of it. When the list is shorter, items match by text first, so an unchanged item keeps its line and continuation, and only reworded items match by position. */
export interface AcceptanceCriteriaBlockEditor {
  edit(markdown: string, items: CriterionEdit[]): string;
}

export class ChecklistAcceptanceCriteriaBlockEditor implements AcceptanceCriteriaBlockEditor {
  edit(markdown: string, items: CriterionEdit[]): string {
    const lines = MarkdownLines.split(markdown);
    const ending = MarkdownLines.dominantEnding(markdown);
    const existing = layeredBodyViews.criteria(markdown);
    const output: (string | undefined)[] = [...lines];
    const plan = this.plan(existing, items);

    existing.forEach((current, position) => {
      const target = plan[position];
      const wanted = target === undefined ? undefined : items[target];
      const line = lines[current.lineIndex] ?? '';

      if (wanted === undefined) {
        const next = existing[position + 1]?.lineIndex ?? lines.length;
        const last = Math.min(
          this.continuationEnd(lines, current.lineIndex),
          next - 1,
        );

        for (let index = current.lineIndex; index <= last; index += 1) {
          output[index] = undefined;
        }
      } else if (wanted.text !== current.text || wanted.done !== current.done) {
        output[current.lineIndex] = MarkdownLines.content(line).replace(
          checklistItemPattern,
          (_match, open: string, box: string, close: string, text: string) => {
            const mark =
              wanted.done === current.done ? box : wanted.done ? 'x' : ' ';
            const reworded = wanted.text === current.text ? text : wanted.text;

            return `${open}${mark}${close}${reworded}${MarkdownLines.endingOf(line)}`;
          },
        );
      }
    });

    const added = items.slice(existing.length);

    if (added.length === 0)
      return output.filter((line) => line !== undefined).join('');

    const last = existing.at(-1);
    const anchor =
      last === undefined ? 0 : this.continuationEnd(lines, last.lineIndex);
    const anchorLine = output[anchor] ?? lines[anchor] ?? '';
    const lead = last === undefined ? ending : '';
    const terminated = MarkdownLines.endingOf(anchorLine) === '' ? ending : '';
    const following = lines[anchor + 1];
    const trail =
      following !== undefined && !MarkdownLines.isBlank(following)
        ? ending
        : '';

    output[anchor] = `${anchorLine}${terminated}${lead}${added
      .map(({ text, done }) => `- [${done ? 'x' : ' '}] ${text}${ending}`)
      .join('')}${trail}`;

    return output.filter((line) => line !== undefined).join('');
  }

  /** For each existing item, the index of the edited item it becomes, or `undefined` when it is dropped. */
  private plan(
    existing: CriterionLine[],
    items: CriterionEdit[],
  ): (number | undefined)[] {
    const positional = existing.map((_item, position) =>
      position < items.length ? position : undefined,
    );

    if (items.length >= existing.length) return positional;

    const anchors: [number, number][] = [];
    let from = 0;

    items.forEach((wanted, target) => {
      const found = existing.findIndex(
        (current, position) => position >= from && current.text === wanted.text,
      );

      if (found === -1) return;

      anchors.push([found, target]);
      from = found + 1;
    });

    const plan: (number | undefined)[] = existing.map(() => undefined);
    const bounds: [number, number][] = [
      ...anchors,
      [existing.length, items.length],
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

  private indentOf(content: string): number {
    let width = 0;

    for (const character of content) {
      if (character === ' ') width += 1;
      else if (character === '\t') width += 4 - (width % 4);
      else break;
    }

    return width;
  }

  /** The index of the last line that belongs to the item at `start`: the lines indented deeper than the item's own marker, the lazy lines and everything inside a fence opened there, with the blank lines between them but none after the last. */
  private continuationEnd(lines: string[], start: number): number {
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
}

export const acceptanceCriteriaBlockEditor: AcceptanceCriteriaBlockEditor =
  new ChecklistAcceptanceCriteriaBlockEditor();
