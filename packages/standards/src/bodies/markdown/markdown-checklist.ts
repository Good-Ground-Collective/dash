import { MarkdownFence } from '#src/bodies/markdown/markdown-fence.js';
import { MarkdownLines } from '#src/bodies/markdown/markdown-lines.js';

export type CriterionLine = {
  lineIndex: number;
  text: string;
  done: boolean;
};

export const checklistItemPattern = /^( {0,3}-\s+\[)([ xX])(\]\s+)(.*)$/;

/** Reads the checklist items of a section, for every format that has acceptance conditions. */
export interface MarkdownChecklist {
  criteria(markdown: string): CriterionLine[];
}

export class FenceAwareMarkdownChecklist implements MarkdownChecklist {
  criteria(markdown: string): CriterionLine[] {
    const fence = new MarkdownFence();
    const items: CriterionLine[] = [];

    MarkdownLines.split(markdown).forEach((line, lineIndex) => {
      const content = MarkdownLines.content(line);

      if (fence.consume(content)) return;

      const match = checklistItemPattern.exec(content);

      if (match === null) return;

      items.push({
        lineIndex,
        text: (match[4] ?? '').trim(),
        done: match[2] !== ' ',
      });
    });

    return items;
  }
}

export const markdownChecklist: MarkdownChecklist =
  new FenceAwareMarkdownChecklist();
