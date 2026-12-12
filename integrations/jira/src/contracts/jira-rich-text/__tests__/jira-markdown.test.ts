import { describe, expect, it } from 'vitest';

import { JiraMarkdown } from '#src/contracts/jira-rich-text/jira-markdown.ts';
import type { AdfNode } from '#src/contracts/jira-rich-text/jira-rich-text.ts';

class Adf {
  static doc(...content: AdfNode[]): AdfNode {
    return { type: 'doc', content };
  }

  static paragraph(...content: AdfNode[]): AdfNode {
    return { type: 'paragraph', content };
  }

  static text(
    value: string,
    ...marks: NonNullable<AdfNode['marks']>[number][]
  ): AdfNode {
    return { type: 'text', text: value, marks };
  }

  static list(type: string, ...items: string[]): AdfNode {
    return {
      type,
      content: items.map((item) => ({
        type: 'listItem',
        content: [Adf.paragraph(Adf.text(item))],
      })),
    };
  }
}

describe('JiraMarkdown.fromDocument', () => {
  it('writes paragraphs apart, with em, strong, code and links', () => {
    const markdown = JiraMarkdown.fromDocument(
      Adf.doc(
        Adf.paragraph(
          Adf.text('Plain '),
          Adf.text('slanted', { type: 'em' }),
          Adf.text(' '),
          Adf.text('bold', { type: 'strong' }),
          Adf.text(' '),
          Adf.text('run()', { type: 'code' }),
        ),
        Adf.paragraph(
          Adf.text('docs', {
            type: 'link',
            attrs: { href: 'https://x.test/a' },
          }),
        ),
      ),
    );

    expect(markdown).toBe(
      'Plain *slanted* **bold** `run()`\n\n[docs](https://x.test/a)',
    );
  });

  it('turns a heading into a strong paragraph and lists into dash and numbered lines', () => {
    const markdown = JiraMarkdown.fromDocument(
      Adf.doc(
        { type: 'heading', attrs: { level: 2 }, content: [Adf.text('Goals')] },
        Adf.list('bulletList', 'one', 'two'),
        Adf.list('orderedList', 'first', 'second'),
      ),
    );

    expect(markdown).toBe('**Goals**\n\n- one\n- two\n\n1. first\n1. second');
  });

  it('writes a code block as one inline-code line per source line', () => {
    const markdown = JiraMarkdown.fromDocument(
      Adf.doc({
        type: 'codeBlock',
        content: [Adf.text('const a = 1;\n\nconst b = 2;')],
      }),
    );

    expect(markdown).toBe('`const a = 1;`\n`const b = 2;`');
  });
});

describe('JiraMarkdown.fromDocument edge cases', () => {
  it('reads the text of nodes it has no rule for', () => {
    const markdown = JiraMarkdown.fromDocument(
      Adf.doc({
        type: 'blockquote',
        content: [
          Adf.paragraph(Adf.text('Quoted ')),
          Adf.paragraph({
            type: 'mention',
            attrs: { id: 'a', text: '@Ada' },
          }),
        ],
      }),
    );

    expect(markdown).toBe('Quoted\n\n@Ada');
  });

  it('keeps edge whitespace outside strong and em delimiters', () => {
    expect(
      JiraMarkdown.fromDocument(
        Adf.doc(
          Adf.paragraph(
            Adf.text('Note: ', { type: 'strong' }),
            Adf.text('read this'),
          ),
        ),
      ),
    ).toBe('**Note:** read this');
    expect(
      JiraMarkdown.fromDocument(
        Adf.doc(Adf.paragraph(Adf.text(' x ', { type: 'em' }), Adf.text('y'))),
      ),
    ).toBe('*x* y');
  });

  it('is null when there is no description or no text', () => {
    expect(JiraMarkdown.fromDocument(null)).toBeNull();
    expect(JiraMarkdown.fromDocument(Adf.doc(Adf.paragraph()))).toBeNull();
  });

  it('truncates at 20,000 characters', () => {
    const markdown = JiraMarkdown.fromDocument(
      Adf.doc(Adf.paragraph(Adf.text('a'.repeat(25_000)))),
    );

    expect(markdown).toHaveLength(20_000);
  });
});
