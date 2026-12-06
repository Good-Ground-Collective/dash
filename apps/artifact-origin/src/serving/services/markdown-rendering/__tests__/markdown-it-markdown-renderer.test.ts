import MarkdownIt from 'markdown-it';
import type { Token } from 'markdown-it';
import { describe, expect, it } from 'vitest';

import { HtmlPage } from '#src/serving/__tests__/support/html-page.ts';
import { MarkdownItMarkdownRenderer } from '#src/serving/services/markdown-rendering/markdown-it-markdown-renderer.ts';
import { TaskListMarkdownRule } from '#src/serving/services/markdown-rendering/task-list-markdown-rule.ts';

const renderer = new MarkdownItMarkdownRenderer();

/** Converted Markdown parsed the way a browser would, so a test can ask what it would run or show. */
class Converted {
  static page(markdown: string): HtmlPage {
    return new HtmlPage({
      html: `<!doctype html><body>${renderer.render({ markdown }).html}</body>`,
    });
  }
}

/** A flat Markdown checklist of unchecked items. */
class Checklist {
  static of(items: number): string {
    return Array.from({ length: items }, () => '- [ ] x').join('\n');
  }
}

/** Counts how often the task-list rule reads a token from the token list, which grows with the list when the rule rescans earlier tokens for each item. The count does not depend on how fast the machine is. */
class TaskListReads {
  static whileMarking(markdown: string): number {
    const converter = new MarkdownIt();
    new TaskListMarkdownRule().install(converter);
    let reads = 0;
    let plain: Token[] = [];
    converter.core.ruler.before('dash_task_lists', 'count_reads', (state) => {
      plain = state.tokens;
      state.tokens = new Proxy(plain, {
        get(target, key) {
          if (/^\d+$/u.test(String(key))) {
            reads += 1;
          }
          // SAFETY: the trap stands in for a read of the wrapped array, so reading the array by the same key returns what the read would have.
          return target[key as keyof Token[]];
        },
      });
    });
    converter.core.ruler.after('dash_task_lists', 'stop_counting', (state) => {
      state.tokens = plain;
    });

    converter.parse(markdown, {});
    return reads;
  }
}

const hostile = [
  '<script>window.owned = 1</script>',
  '',
  '<img src=x onerror="window.owned = 2">',
  '',
  '<div onclick="window.owned = 3">inline <b onmouseover="x()">tag</b></div>',
  '',
  '[run](javascript:window.owned=4) [mixed](JaVaScRiPt:alert(1)) [entity](&#106;avascript:alert(1))',
  '',
  '[data](data:text/html;base64,PHNjcmlwdD48L3NjcmlwdD4=) [vb](vbscript:msgbox(1))',
  '',
  '<a href="javascript:alert(1)" onclick="alert(2)">raw link</a>',
  '',
  '![x](javascript:alert(1))',
].join('\n');

describe('Markdown with HTML, links and handlers meant to run', () => {
  it('creates no script, image, element, handler attribute or link', () => {
    const page = Converted.page(hostile);

    expect(page.count('script, img, div, b, a')).toBe(0);
    expect(page.count('[onerror], [onclick], [onmouseover]')).toBe(0);
  });

  it('keeps the markup in the text as text the reader can see', () => {
    const [text] = Converted.page(hostile).texts('body');

    expect(text).toContain('<script>window.owned = 1</script>');
    expect(text).toContain('<img src=x onerror="window.owned = 2">');
    expect(text).toContain('[run](javascript:window.owned=4)');
  });
});

describe('links that are safe to follow', () => {
  it('carry rel="noreferrer" and open nowhere new, whether web, mail or in-page', () => {
    const page = Converted.page(
      '[a](https://example.com/a) [b](mailto:a@example.com) [c](#top) [d](/relative)',
    );

    expect(page.attributes({ selector: 'a', name: 'href' })).toEqual([
      'https://example.com/a',
      'mailto:a@example.com',
      '#top',
      '/relative',
    ]);
    expect(page.attributes({ selector: 'a', name: 'rel' })).toEqual(
      Array.from({ length: 4 }, () => 'noreferrer'),
    );
    expect(page.attributes({ selector: 'a', name: 'target' })).toEqual(
      Array.from({ length: 4 }, () => null),
    );
  });
});

describe('GitHub-flavoured Markdown', () => {
  it('renders a table', () => {
    const page = Converted.page('| a | b |\n|:--|--:|\n| 1 | 2 |');

    expect(page.texts('th')).toEqual(['a', 'b']);
    expect(page.texts('td')).toEqual(['1', '2']);
  });

  it('renders task list items as disabled checkboxes, checked or not', () => {
    const page = Converted.page('- [ ] open\n- [x] done\n- plain\n');

    expect(
      page.attributes({ selector: 'input[type=checkbox]', name: 'checked' }),
    ).toEqual([null, '']);
    expect(
      page.attributes({ selector: 'input[type=checkbox]', name: 'disabled' }),
    ).toEqual(['', '']);
    expect(page.attributes({ selector: 'ul', name: 'class' })).toEqual([
      'contains-task-list',
    ]);
    expect(page.texts('li').map((text) => text.trim())).toEqual([
      'open',
      'done',
      'plain',
    ]);
  });

  it('marks only the list that holds a task when task lists are nested', () => {
    const page = Converted.page(
      '- plain\n  - [ ] nested task\n- other\n\n1. [x] ordered task\n',
    );

    expect(page.attributes({ selector: 'ul', name: 'class' })).toEqual([
      null,
      'contains-task-list',
    ]);
    expect(page.attributes({ selector: 'ol', name: 'class' })).toEqual([
      'contains-task-list',
    ]);
    expect(page.count('li.task-list-item')).toBe(2);
  });

  it('renders a very large checklist', () => {
    const markdown = Checklist.of(20_000);

    const html = renderer.render({ markdown }).html;

    expect(html.match(/task-list-checkbox/gu)).toHaveLength(20_000);
  });

  it('reads each token of a checklist a fixed number of times, however long the list', () => {
    const short = TaskListReads.whileMarking(Checklist.of(1_000));
    const long = TaskListReads.whileMarking(Checklist.of(4_000));

    expect(long).toBeLessThanOrEqual(4 * short);
  });

  it('renders fenced code with its language and keeps its tags literal', () => {
    const page = Converted.page('```ts\nconst a = "<b>";\n```');

    expect(page.texts('pre code.language-ts')).toEqual(['const a = "<b>";\n']);
    expect(page.count('b')).toBe(0);
  });

  it('renders strikethrough', () => {
    expect(Converted.page('~~gone~~').texts('s')).toEqual(['gone']);
  });
});

describe('headings', () => {
  const ids = (markdown: string): (string | null)[] =>
    Converted.page(markdown).attributes({ selector: 'h1, h2', name: 'id' });

  it('get ids from their text, with -1 after the first repeat', () => {
    expect(ids('## Risks\n\n## Risks\n\n## Risks\n\n# !!!')).toEqual([
      'risks',
      'risks-1',
      'risks-2',
      'section',
    ]);
  });

  it('turn every space into a hyphen and drop other punctuation', () => {
    expect(ids('# Plan: Q1 & Q2\n\n## snake_case - kept')).toEqual([
      'plan-q1--q2',
      'snake_case---kept',
    ]);
  });

  it('are made from the text a reader sees, not the link address', () => {
    expect(
      ids('## See [the docs](https://x.example/a) and `code`\n\n## *Bold* one'),
    ).toEqual(['see-the-docs-and-code', 'bold-one']);
  });

  it('never share an id, even when a later heading is named like an earlier suffix', () => {
    const emitted = ids('# Risks\n\n# Risks\n\n# Risks-1\n\n# Risks');

    expect(emitted).toEqual(['risks', 'risks-1', 'risks-1-1', 'risks-2']);
    expect(new Set(emitted).size).toBe(emitted.length);
  });

  it('can be reached by the id the picker would build', () => {
    const page = Converted.page('## Open questions');

    expect(page.texts('#open-questions')).toEqual(['Open questions']);
  });
});

describe('fenced mermaid blocks', () => {
  const diagram = '```mermaid\ngraph TD\n  A["<b>x</b>"] --> B\n```';

  it('become diagram source, escaped, and say the page needs Mermaid', () => {
    const rendered = renderer.render({ markdown: diagram });
    const page = new HtmlPage({ html: rendered.html });

    expect(rendered.hasDiagrams).toBe(true);
    expect(page.texts('figure pre.mermaid')).toEqual([
      'graph TD\n  A["<b>x</b>"] --> B\n',
    ]);
    expect(page.count('b')).toBe(0);
  });

  it('say nothing is waiting when the document has other fences only', () => {
    expect(renderer.render({ markdown: '```js\nx\n```' }).hasDiagrams).toBe(
      false,
    );
  });

  it('count again for each conversion, not across them', () => {
    renderer.render({ markdown: diagram });

    expect(renderer.render({ markdown: 'text' }).hasDiagrams).toBe(false);
  });
});
