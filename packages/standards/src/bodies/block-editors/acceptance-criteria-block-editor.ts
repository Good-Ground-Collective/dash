import {
  checklistItemPattern,
  layeredBodyViews,
} from '#src/bodies/layered-body/layered-body-views.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';

const blockStart =
  /^ {0,3}(?:#{1,6}(?:\s|$)|[-*+](?:\s|$)|\d+[.)](?:\s|$)|(?:`{3,}|~{3,})|<)/;

export type CriterionEdit = { text: string; done: boolean };

/** Applies an edited checklist to an Acceptance Criteria block. A ticked box changes one character, a reworded item changes its own line, and prose between items stays where it is. */
export interface AcceptanceCriteriaBlockEditor {
  edit(markdown: string, items: CriterionEdit[]): string;
}

export class ChecklistAcceptanceCriteriaBlockEditor implements AcceptanceCriteriaBlockEditor {
  edit(markdown: string, items: CriterionEdit[]): string {
    const lines = MarkdownLines.split(markdown);
    const ending = MarkdownLines.dominantEnding(markdown);
    const existing = layeredBodyViews.criteria(markdown);
    const output: (string | undefined)[] = [...lines];

    existing.forEach((current, position) => {
      const wanted = items[position];
      const line = lines[current.lineIndex] ?? '';

      if (wanted === undefined) {
        output[current.lineIndex] = undefined;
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

  /** The index of the last line that belongs to the item at `start`: the indented lines and the lazy lines that follow it. */
  private continuationEnd(lines: string[], start: number): number {
    let end = start;

    for (let index = start + 1; index < lines.length; index += 1) {
      const content = MarkdownLines.content(lines[index] ?? '');

      if (content.trim() === '') break;
      if (!/^(?: {2,}|\t)/.test(content) && blockStart.test(content)) break;

      end = index;
    }

    return end;
  }
}

export const acceptanceCriteriaBlockEditor: AcceptanceCriteriaBlockEditor =
  new ChecklistAcceptanceCriteriaBlockEditor();
