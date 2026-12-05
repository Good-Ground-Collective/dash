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
  it('reads paragraphs split by a blank line', () => {
    expect(ContextMarkdown.parse('One line\nstill one.\n\nTwo.')).toEqual([
      {
        kind: 'paragraph',
        children: [{ kind: 'text', text: 'One line still one.' }],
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
