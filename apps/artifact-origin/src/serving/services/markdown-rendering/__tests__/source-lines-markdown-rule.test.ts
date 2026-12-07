import { describe, expect, it } from 'vitest';

import { MarkdownItMarkdownRenderer } from '#src/serving/services/markdown-rendering/markdown-it-markdown-renderer.ts';

const renderer = new MarkdownItMarkdownRenderer();

/** The `data-source-lines` ranges of the blocks with a given tag, in document order. */
class SourceLines {
  static of(props: { markdown: string; selector: string }): string[] {
    const { html } = renderer.render({
      markdown: props.markdown,
      sourceLines: true,
    });
    const tag = props.selector;
    const pattern = new RegExp(
      `<${tag}[^>]* data-source-lines="(\\d+-\\d+)"`,
      'gu',
    );
    return [...html.matchAll(pattern)].map((match) => match[1] ?? '');
  }
}

describe('source lines', () => {
  it('give each paragraph and heading its 1-based inclusive line range', () => {
    const markdown = '# Title\n\nOne\ntwo\n\n## Next\n\nLast\n';

    expect(SourceLines.of({ markdown, selector: 'h[12]' })).toEqual([
      '1-1',
      '6-6',
    ]);
    expect(SourceLines.of({ markdown, selector: 'p' })).toEqual(['3-4', '8-8']);
  });

  it('give lists and each list item their own range, tight or loose', () => {
    const markdown = '- a\n- b\n  more\n\n1. x\n\n   y\n2. z\n';

    expect(SourceLines.of({ markdown, selector: 'ul' })).toEqual(['1-3']);
    expect(SourceLines.of({ markdown, selector: 'ol' })).toEqual(['5-8']);
    expect(SourceLines.of({ markdown, selector: 'li' })).toEqual([
      '1-1',
      '2-3',
      '5-7',
      '8-8',
    ]);
    expect(SourceLines.of({ markdown, selector: 'p' })).toEqual([
      '5-5',
      '7-7',
      '8-8',
    ]);
  });
});

describe('source lines in tables, code and quotes', () => {
  it('end at the last non-blank source line, so a blank line after an item is not part of it', () => {
    const markdown = '- a\n- b\n  more\n\nAfter\n';

    expect(SourceLines.of({ markdown, selector: 'li' })).toEqual([
      '1-1',
      '2-3',
    ]);
    expect(SourceLines.of({ markdown, selector: 'ul' })).toEqual(['1-3']);
  });

  it('give a nested list item its own range inside its parent', () => {
    const markdown = '- parent\n  - child one\n  - child two\n\n- sibling\n';

    expect(SourceLines.of({ markdown, selector: 'li' })).toEqual([
      '1-3',
      '2-2',
      '3-3',
      '5-5',
    ]);
  });
});

describe('source lines in tables, code and quotes', () => {
  it('give a table and each row their range', () => {
    const markdown = 'Intro\n\n| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n';

    expect(SourceLines.of({ markdown, selector: 'table' })).toEqual(['3-6']);
    expect(SourceLines.of({ markdown, selector: 'tr' })).toEqual([
      '3-3',
      '5-5',
      '6-6',
    ]);
  });

  it('put a fenced code block range on the pre, not the code, and cover the fences', () => {
    const markdown = 'Before\n\n```ts\nconst a = 1;\nconst b = 2;\n```\n';
    const { html } = renderer.render({ markdown, sourceLines: true });

    expect(html).toContain(
      '<pre data-source-lines="3-6"><code class="language-ts">',
    );
    expect(html).not.toContain('<code data-source-lines');
  });

  it('put an indented code block range on the pre', () => {
    const { html } = renderer.render({
      markdown: 'Text\n\n    one\n    two\n',
      sourceLines: true,
    });

    expect(html).toContain('<pre data-source-lines="3-4"><code>');
  });

  it('put a diagram fence range on its figure', () => {
    const { html } = renderer.render({
      markdown: '```mermaid\ngraph TD\n  A --> B\n```\n',
      sourceLines: true,
    });

    expect(html).toContain(
      '<figure data-source-lines="1-4" class="dash-diagram">',
    );
  });

  it('give blockquotes and the paragraphs inside them their ranges', () => {
    const markdown = 'Intro\n\n> quoted\n> still\n>\n> second\n';

    expect(SourceLines.of({ markdown, selector: 'blockquote' })).toEqual([
      '3-6',
    ]);
    expect(SourceLines.of({ markdown, selector: 'p' })).toEqual([
      '1-1',
      '3-4',
      '6-6',
    ]);
  });

  it('give a rule its line and leave a source with no front matter starting at line 1', () => {
    const markdown = 'Top\n\n---\n\nBottom\n';

    expect(SourceLines.of({ markdown, selector: 'hr' })).toEqual(['3-3']);
    expect(SourceLines.of({ markdown, selector: 'p' })).toEqual(['1-1', '5-5']);
  });

  it('are absent unless asked for, so Markdown artifacts render as before', () => {
    const markdown = '# T\n\n- a\n\n```\nx\n```\n\n| a |\n|---|\n| 1 |\n';

    expect(renderer.render({ markdown }).html).not.toContain(
      'data-source-lines',
    );
  });
});
