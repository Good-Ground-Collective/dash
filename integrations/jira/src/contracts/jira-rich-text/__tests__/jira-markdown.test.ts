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
});

describe('JiraMarkdown.fromDocument marks and links', () => {
  it('writes strong and em together as strong around em, and a link without inner marks', () => {
    expect(
      JiraMarkdown.fromDocument(
        Adf.doc(
          Adf.paragraph(Adf.text('x', { type: 'strong' }, { type: 'em' })),
        ),
      ),
    ).toBe('**_x_**');
    expect(
      JiraMarkdown.fromDocument(
        Adf.doc(
          Adf.paragraph(
            Adf.text(
              'x',
              { type: 'strong' },
              { type: 'link', attrs: { href: 'https://x.test/a' } },
            ),
          ),
        ),
      ),
    ).toBe('[x](https://x.test/a)');
  });

  it('percent-encodes whitespace and parentheses in a link address', () => {
    expect(
      JiraMarkdown.fromDocument(
        Adf.doc(
          Adf.paragraph(
            Adf.text('x', {
              type: 'link',
              attrs: { href: 'https://x.test/a b/(c)' },
            }),
          ),
        ),
      ),
    ).toBe('[x](https://x.test/a%20b/%28c%29)');
  });
});

describe('JiraMarkdown.fromDocument code blocks', () => {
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

describe('JiraMarkdown.fromDocument backticks in code', () => {
  it('fences inline code and code block lines with more backticks than the text holds', () => {
    const inline = JiraMarkdown.fromDocument(
      Adf.doc(Adf.paragraph(Adf.text('a`b', { type: 'code' }))),
    );
    const block = JiraMarkdown.fromDocument(
      Adf.doc({ type: 'codeBlock', content: [Adf.text('x``y')] }),
    );

    expect(inline).toBe('``a`b``');
    expect(block).toBe('```x``y```');
  });

  it('pads code that starts or ends with a backtick', () => {
    const markdown = JiraMarkdown.fromDocument(
      Adf.doc(Adf.paragraph(Adf.text('`a`', { type: 'code' }))),
    );

    expect(markdown).toBe('`` `a` ``');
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
});

describe('JiraMarkdown.fromDocument truncation', () => {
  it('truncates at 20,000 characters', () => {
    const markdown = JiraMarkdown.fromDocument(
      Adf.doc(Adf.paragraph(Adf.text('a'.repeat(25_000)))),
    );

    expect(markdown).toHaveLength(20_000);
  });

  it('leaves a description under the limit unchanged', () => {
    expect(
      JiraMarkdown.fromDocument(
        Adf.doc(Adf.paragraph(Adf.text('a'.repeat(19_990)))),
      ),
    ).toHaveLength(19_990);
  });

  it('never cuts inside a strong run', () => {
    const markdown = JiraMarkdown.fromDocument(
      Adf.doc(
        Adf.paragraph(
          Adf.text('a'.repeat(19_990)),
          Adf.text('b'.repeat(50), { type: 'strong' }),
        ),
      ),
    );

    expect(markdown).toBe('a'.repeat(19_990));
  });

  it('never leaves a lone surrogate at the limit', () => {
    const markdown = JiraMarkdown.fromDocument(
      Adf.doc(Adf.paragraph(Adf.text(`${'a'.repeat(19_999)}😀`))),
    );

    expect(markdown?.length).toBeLessThanOrEqual(20_000);
    expect(markdown?.isWellFormed()).toBe(true);
  });

  it('stops a list at the last whole line that fits', () => {
    const markdown = JiraMarkdown.fromDocument(
      Adf.doc(
        Adf.paragraph(Adf.text('a'.repeat(19_990))),
        Adf.list('bulletList', 'one', 'two'),
      ),
    );

    expect(markdown).toBe(`${'a'.repeat(19_990)}\n\n- one`);
  });
});
