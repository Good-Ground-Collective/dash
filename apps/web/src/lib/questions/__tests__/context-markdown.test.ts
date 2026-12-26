import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { ContextMarkdown } from '#lib/questions/context-markdown.ts';
import ContextBody from '#lib/questions-ui/ContextBody.svelte';

class Rendered {
  static html(source: string): string {
    return render(ContextBody, { props: { source } }).body.replaceAll(
      /<!--.*?-->/gu,
      '',
    );
  }
}

describe('ContextMarkdown', () => {
  it('reads paragraphs split by a blank line, keeping single line breaks', () => {
    expect(ContextMarkdown.parse('One line\nstill one.\n\nTwo.')).toEqual([
      {
        kind: 'paragraph',
        children: [
          { kind: 'text', text: 'One line' },
          { kind: 'break' },
          { kind: 'text', text: 'still one.' },
        ],
      },
      { kind: 'paragraph', children: [{ kind: 'text', text: 'Two.' }] },
    ]);
  });

  it('reads a bullet list after a paragraph, with a wrapped item', () => {
    const blocks = ContextMarkdown.parse(
      'Two calls:\n- first\n* second\n  wrapped\n\nDone.',
    );

    expect(blocks.map(({ kind }) => kind)).toEqual([
      'paragraph',
      'list',
      'paragraph',
    ]);
    expect(blocks[1]).toEqual({
      kind: 'list',
      items: [
        [{ kind: 'text', text: 'first' }],
        [{ kind: 'text', text: 'second wrapped' }],
      ],
    });
  });

  it('reads a numbered list and where it starts', () => {
    expect(ContextMarkdown.parse('Steps:\n1. first\n2) second')).toEqual([
      { kind: 'paragraph', children: [{ kind: 'text', text: 'Steps:' }] },
      {
        kind: 'numbered-list',
        start: 1,
        items: [
          [{ kind: 'text', text: 'first' }],
          [{ kind: 'text', text: 'second' }],
        ],
      },
    ]);
    expect(ContextMarkdown.parse('3. third')[0]).toMatchObject({ start: 3 });
  });

  it('keeps a number that only opens a wrapped line inside its paragraph', () => {
    const blocks = ContextMarkdown.parse(
      'It merges after PR\n12. That is all.',
    );

    expect(blocks.map(({ kind }) => kind)).toEqual(['paragraph']);
  });
});

describe('ContextMarkdown nesting', () => {
  it('keeps nested bullets as items of their own', () => {
    const [list] = ContextMarkdown.parse('- outer\n    - inner');

    expect(list).toEqual({
      kind: 'list',
      items: [
        [{ kind: 'text', text: 'outer' }],
        [{ kind: 'text', text: 'inner' }],
      ],
    });
  });
});

describe('ContextMarkdown.inline', () => {
  it('reads markers that wrap over a line break', () => {
    expect(
      ContextMarkdown.inline('**a\nb** `c\nd` [e\nf](https://x.test/g)'),
    ).toEqual([
      {
        kind: 'strong',
        children: [
          { kind: 'text', text: 'a' },
          { kind: 'break' },
          { kind: 'text', text: 'b' },
        ],
      },
      { kind: 'text', text: ' ' },
      { kind: 'code', text: 'c d' },
      { kind: 'text', text: ' ' },
      { kind: 'link', text: 'e f', url: 'https://x.test/g' },
    ]);
  });

  it('reads emphasis, strong text, inline code and a link', () => {
    expect(
      ContextMarkdown.inline('a *b* **c** `d` [e](https://x.test/f) _g_'),
    ).toEqual([
      { kind: 'text', text: 'a ' },
      { kind: 'emphasis', children: [{ kind: 'text', text: 'b' }] },
      { kind: 'text', text: ' ' },
      { kind: 'strong', children: [{ kind: 'text', text: 'c' }] },
      { kind: 'text', text: ' ' },
      { kind: 'code', text: 'd' },
      { kind: 'text', text: ' ' },
      { kind: 'link', text: 'e', url: 'https://x.test/f' },
      { kind: 'text', text: ' ' },
      { kind: 'emphasis', children: [{ kind: 'text', text: 'g' }] },
    ]);
  });

  it('keeps balanced parentheses inside a link address', () => {
    expect(
      ContextMarkdown.inline('[x](https://en.wikipedia.org/wiki/A_(b))'),
    ).toEqual([
      {
        kind: 'link',
        text: 'x',
        url: 'https://en.wikipedia.org/wiki/A_(b)',
      },
    ]);
  });

  it('ends a link inside prose parentheses before the outer one', () => {
    expect(ContextMarkdown.inline('(see [x](https://a.test/b))')).toEqual([
      { kind: 'text', text: '(see ' },
      { kind: 'link', text: 'x', url: 'https://a.test/b' },
      { kind: 'text', text: ')' },
    ]);
  });

  it('leaves snake_case words and unmatched markers as text', () => {
    expect(ContextMarkdown.inline('use my_var_name and 2 * 3')).toEqual([
      { kind: 'text', text: 'use my_var_name and 2 * 3' },
    ]);
  });
});

describe('ContextBody', () => {
  it('renders the subset as elements', () => {
    const html = Rendered.html(
      'Needs **both**, see `Tool`:\n\n- a *bit*\n- [docs](https://x.test/d)',
    );

    expect(html).toContain('<strong>both</strong>');
    expect(html).toContain('<code');
    expect(html).toContain('>Tool</code>');
    expect(html).toContain('<em>');
    expect(html.match(/<li>/gu)).toHaveLength(2);
  });

  it('renders line breaks and numbered lists', () => {
    const html = Rendered.html('One\ntwo\n\n2. b\n3. c');

    expect(html).toContain('<br/>');
    expect(html).toMatch(/<ol[^>]*start="2"/u);
    expect(html.match(/<li/gu)).toHaveLength(2);
  });

  it('shows a link as its text and its address, never as a link', () => {
    const html = Rendered.html('[the docs](https://x.test/d)');

    expect(html).toContain('the docs');
    expect(html).toContain('(https://x.test/d)');
    expect(html).not.toContain('<a');
  });

  it('keeps raw HTML and script URLs literal', () => {
    const html = Rendered.html(
      '<img src=x onerror=alert(1)> <script>alert(2)</script>\n\n[go](javascript:alert(3)) **<b>bold</b>**',
    );

    expect(html).toContain('&lt;img src=x onerror=alert(1)>');
    expect(html).toContain('&lt;script>alert(2)&lt;/script>');
    expect(html).not.toMatch(/<(img|script|b)[\s>]/u);
    expect(html).not.toContain('<a');
    expect(html).toContain('&lt;b>bold&lt;/b>');
  });
});

describe('ContextMarkdown GitHub bodies', () => {
  it('reads ATX headings at their level, closing the paragraph before them', () => {
    expect(
      ContextMarkdown.parse('Intro\n## Problem *Statement* ##\nBody.\n#nope'),
    ).toEqual([
      { kind: 'paragraph', children: [{ kind: 'text', text: 'Intro' }] },
      {
        kind: 'heading',
        level: 2,
        children: [
          { kind: 'text', text: 'Problem ' },
          { kind: 'emphasis', children: [{ kind: 'text', text: 'Statement' }] },
        ],
      },
      {
        kind: 'paragraph',
        children: [
          { kind: 'text', text: 'Body.' },
          { kind: 'break' },
          { kind: 'text', text: '#nope' },
        ],
      },
    ]);
  });

  it('reads a task list with each box ticked or not', () => {
    expect(ContextMarkdown.parse('- [ ] open\n- [x] done\n* [X] also')).toEqual(
      [
        {
          kind: 'task-list',
          items: [
            { checked: false, children: [{ kind: 'text', text: 'open' }] },
            { checked: true, children: [{ kind: 'text', text: 'done' }] },
            { checked: true, children: [{ kind: 'text', text: 'also' }] },
          ],
        },
      ],
    );
  });

  it('drops headings with no text, with or without a space after the hashes', () => {
    expect(ContextMarkdown.parse('##\n## \nText')).toEqual([
      { kind: 'paragraph', children: [{ kind: 'text', text: 'Text' }] },
    ]);
  });

  it('keeps the box as text in a list where not every item has one', () => {
    expect(ContextMarkdown.parse('- [ ] open\n- plain')).toEqual([
      {
        kind: 'list',
        items: [
          [{ kind: 'text', text: '[ ] open' }],
          [{ kind: 'text', text: 'plain' }],
        ],
      },
    ]);
  });
});

describe('ContextMarkdown fenced code', () => {
  it('reads a line opening with triple-backtick inline code as a paragraph', () => {
    expect(ContextMarkdown.parse('```npm ci``` first\n\nThen this')).toEqual([
      {
        kind: 'paragraph',
        children: [
          { kind: 'code', text: 'npm ci' },
          { kind: 'text', text: ' first' },
        ],
      },
      { kind: 'paragraph', children: [{ kind: 'text', text: 'Then this' }] },
    ]);
  });

  it('keeps a fenced code block verbatim, markers and blank lines included', () => {
    expect(
      ContextMarkdown.parse(
        'Before\n```yaml\n# not a heading\n- not: a list\n\n  indented\n```\nAfter',
      ),
    ).toEqual([
      { kind: 'paragraph', children: [{ kind: 'text', text: 'Before' }] },
      {
        kind: 'code-block',
        text: '# not a heading\n- not: a list\n\n  indented',
      },
      { kind: 'paragraph', children: [{ kind: 'text', text: 'After' }] },
    ]);
  });

  it('runs an unclosed fence to the end of the text', () => {
    expect(ContextMarkdown.parse('~~~\nleft open')).toEqual([
      { kind: 'code-block', text: 'left open' },
    ]);
  });
});

describe('ContextBody GitHub bodies', () => {
  it('renders headings, read-only task boxes and code blocks', () => {
    const html = Rendered.html(
      '## Criteria\n\n- [ ] open\n- [x] done\n\n```\n<b>x</b>\n```',
    );

    expect(html).toMatch(/<p class="heading[^"]*"[^>]*>Criteria/u);
    expect(html).not.toContain('role="heading"');
    expect(html).not.toContain('aria-level');
    expect(html.match(/type="checkbox"/gu)).toHaveLength(2);
    expect(html.match(/disabled/gu)).toHaveLength(2);
    expect(
      html.match(/<label[^>]*>\s*<input[^>]*type="checkbox"/gu),
    ).toHaveLength(2);
    expect(html).toMatch(/<input[^>]*checked/u);
    expect(html).toMatch(
      /<pre[^>]*><code[^>]*>&lt;b>x&lt;\/b><\/code><\/pre>/u,
    );
    expect(html).not.toContain('##');
    expect(html).not.toContain('[ ]');
  });
});
