import { listItemEditing } from '#src/bodies/block-editors/list-item-editing.js';
import {
  checklistItemPattern,
  layeredBodyViews,
} from '#src/bodies/layered-body/layered-body-views.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';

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
    const plan = listItemEditing.plan(
      existing.map(({ text }) => text),
      items.map(({ text }) => text),
    );

    existing.forEach((current, position) => {
      const target = plan[position];
      const wanted = target === undefined ? undefined : items[target];
      const line = lines[current.lineIndex] ?? '';

      if (wanted === undefined) {
        const next = existing[position + 1]?.lineIndex ?? lines.length;
        const last = Math.min(
          listItemEditing.continuationEnd(lines, current.lineIndex),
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
      last === undefined
        ? 0
        : listItemEditing.continuationEnd(lines, last.lineIndex);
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
}

export const acceptanceCriteriaBlockEditor: AcceptanceCriteriaBlockEditor =
  new ChecklistAcceptanceCriteriaBlockEditor();
