import { ContextMarkdown } from '#lib/questions/context-markdown.ts';
import type {
  ContextBlock,
  ContextInline,
} from '#lib/questions/context-markdown-types.ts';

const leadLimit = 200;

/** The line of a question that asks, if it has a short one, and the rest of what it says. */
export interface QuestionParts {
  lead: readonly ContextInline[] | null;
  body: readonly ContextBlock[];
}

/**
 * A question as a person reads it: the line that asks, then the detail under it. The asking line
 * is the first line of text, or a heading, when it is short. A longer one is all detail, as a whole paragraph
 * in a heading's weight is hard to read.
 */
export class QuestionMarkdown {
  static read(source: string): QuestionParts {
    const blocks = ContextMarkdown.parse(source);
    const [first, ...rest] = blocks;
    if (first?.kind === 'heading') {
      return QuestionMarkdown.plain(first.children).length > leadLimit
        ? { lead: null, body: blocks }
        : { lead: first.children, body: rest };
    }
    if (first?.kind !== 'paragraph') return { lead: null, body: blocks };

    const end = first.children.findIndex(({ kind }) => kind === 'break');
    const lead = end === -1 ? first.children : first.children.slice(0, end);
    if (QuestionMarkdown.plain(lead).length > leadLimit) {
      return { lead: null, body: blocks };
    }

    return {
      lead,
      body:
        end === -1
          ? rest
          : [
              { kind: 'paragraph', children: first.children.slice(end + 1) },
              ...rest,
            ],
    };
  }

  /** The question on one line with no markup, for a heading or a label: the asking line, or everything when there is none. */
  static summary(source: string): string {
    const { lead, body } = QuestionMarkdown.read(source);
    if (lead !== null) return QuestionMarkdown.plain(lead);

    return body.flatMap((block) => QuestionMarkdown.texts(block)).join(' ');
  }

  /** A block's text, one entry per paragraph, heading, item or code block. */
  private static texts(block: ContextBlock): string[] {
    switch (block.kind) {
      case 'paragraph':
      case 'heading':
        return [QuestionMarkdown.plain(block.children)];
      case 'code-block':
        return [block.text.replaceAll(/\s+/gu, ' ').trim()];
      case 'task-list':
        return block.items.map(({ children }) =>
          QuestionMarkdown.plain(children),
        );
      default:
        return block.items.map((runs) => QuestionMarkdown.plain(runs));
    }
  }

  private static plain(runs: readonly ContextInline[]): string {
    return runs
      .map((run) => {
        if (run.kind === 'break') return ' ';
        return run.kind === 'emphasis' || run.kind === 'strong'
          ? QuestionMarkdown.plain(run.children)
          : run.text;
      })
      .join('');
  }
}
