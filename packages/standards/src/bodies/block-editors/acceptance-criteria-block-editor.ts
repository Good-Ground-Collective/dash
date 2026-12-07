import {
  checklistItemPattern,
  layeredBodyViews,
} from '#src/bodies/layered-body-views.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';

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
      } else if (wanted.text !== current.text) {
        output[current.lineIndex] =
          `- [${wanted.done ? 'x' : ' '}] ${wanted.text}${MarkdownLines.endingOf(line)}`;
      } else if (wanted.done !== current.done) {
        output[current.lineIndex] = MarkdownLines.content(line).replace(
          checklistItemPattern,
          (_match, open: string, _box: string, close: string, text: string) =>
            `${open}${wanted.done ? 'x' : ' '}${close}${text}${MarkdownLines.endingOf(line)}`,
        );
      }
    });

    const added = items.slice(existing.length);

    if (added.length === 0)
      return output.filter((line) => line !== undefined).join('');

    const anchor = existing.at(-1)?.lineIndex ?? 0;
    const anchorLine = output[anchor] ?? lines[anchor] ?? '';
    const lead = existing.length === 0 ? ending : '';
    const terminated = MarkdownLines.endingOf(anchorLine) === '' ? ending : '';

    output[anchor] = `${anchorLine}${terminated}${lead}${added
      .map(({ text, done }) => `- [${done ? 'x' : ' '}] ${text}${ending}`)
      .join('')}`;

    return output.filter((line) => line !== undefined).join('');
  }
}

export const acceptanceCriteriaBlockEditor: AcceptanceCriteriaBlockEditor =
  new ChecklistAcceptanceCriteriaBlockEditor();
