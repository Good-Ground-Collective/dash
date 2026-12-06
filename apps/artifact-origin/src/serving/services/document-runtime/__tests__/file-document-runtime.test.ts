import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { HtmlPage } from '#src/serving/__tests__/support/html-page.ts';
import { FileDocumentRuntime } from '#src/serving/services/document-runtime/file-document-runtime.ts';

const fakeMermaid = `
window.mermaidCalls = [];
window.mermaid = {
  initialize(options) { window.mermaidCalls.push({ initialize: options }); },
  async render(id, source) {
    window.mermaidCalls.push({ render: source, id });
    for (const doomed of [id, 'd' + id]) {
      document.getElementById(doomed)?.remove();
    }
    if (source.includes('broken')) { throw new Error('Parse error on line 1'); }
    return { svg: '<svg viewBox="0 0 640 100"><text>' + source.length + '</text></svg>' };
  },
};
`;

const document = `<!doctype html><html data-theme="disciplined" data-mode="light"><body>
<h2 id="dash-diagram-1">Dash diagram 1</h2>
<a id="outside" href="https://example.com/">out</a>
<a id="inside" href="#top">in</a>
<figure><pre class="mermaid">graph TD\n  A --&gt; B</pre></figure>
<figure><pre class="mermaid">broken</pre></figure>
</body></html>`;

const mermaidCallsSchema = z.array(
  z.object({
    initialize: z
      .object({
        startOnLoad: z.boolean(),
        securityLevel: z.string(),
        theme: z.string(),
        themeVariables: z.object({ darkMode: z.boolean() }),
      })
      .optional(),
    render: z.string().optional(),
    id: z.string().optional(),
  }),
);

/** A page with the document runtime running in it, and the Mermaid it was given. */
class RuntimePage {
  readonly page: HtmlPage;

  constructor(props: { html: string; withMermaid: boolean }) {
    this.page = new HtmlPage({ html: props.html });
    if (props.withMermaid) {
      this.page.run(fakeMermaid);
    }
    this.page.run(new FileDocumentRuntime().script());
  }

  get calls(): z.output<typeof mermaidCallsSchema> {
    return this.page.json({
      expression: 'window.mermaidCalls',
      schema: mermaidCallsSchema,
    });
  }

  get initializations(): { darkMode: boolean }[] {
    return this.calls.flatMap(({ initialize }) =>
      initialize === undefined ? [] : [initialize.themeVariables],
    );
  }

  get renderIds(): string[] {
    return this.calls.flatMap(({ render, id }) =>
      render === undefined || id === undefined ? [] : [id],
    );
  }

  get rendered(): (string | undefined)[] {
    return this.calls.flatMap(({ render }) =>
      render === undefined ? [] : [render],
    );
  }
}

let runtime: RuntimePage;

afterEach(() => {
  runtime.page.close();
});

describe('links in a page', () => {
  it('never navigate away, except to a place in the same page', () => {
    runtime = new RuntimePage({ html: document, withMermaid: true });

    expect(runtime.page.clickIsPrevented('#outside')).toBe(true);
    expect(runtime.page.clickIsPrevented('#inside')).toBe(false);
  });
});

describe('diagrams in a page', () => {
  it('are drawn strictly, in the base theme, from the source in the page', async () => {
    runtime = new RuntimePage({ html: document, withMermaid: true });

    await vi.waitFor(() => {
      expect(runtime.page.count('svg')).toBe(1);
    });
    expect(runtime.calls[0]?.initialize).toMatchObject({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      themeVariables: { darkMode: false },
    });
    expect(runtime.rendered).toEqual(['graph TD\n  A --> B', 'broken']);
  });

  it('keep their natural width so a wide one scrolls on its own', async () => {
    runtime = new RuntimePage({ html: document, withMermaid: true });

    await vi.waitFor(() => {
      expect(runtime.page.count('svg')).toBe(1);
    });

    expect(runtime.page.style({ selector: 'svg', property: 'width' })).toBe(
      '640px',
    );
    expect(runtime.page.style({ selector: 'svg', property: 'max-width' })).toBe(
      'none',
    );
  });

  it('show why one could not be drawn, with its source, and still draw the rest', async () => {
    runtime = new RuntimePage({ html: document, withMermaid: true });

    await vi.waitFor(() => {
      expect(runtime.page.count('.dash-diagram-error')).toBe(1);
    });

    expect(runtime.page.texts('.dash-diagram-error')).toEqual([
      'This diagram could not be drawn: Parse error on line 1',
    ]);
    expect(runtime.page.texts('.dash-diagram-canvas pre')).toEqual(['broken']);
    expect(runtime.page.count('svg')).toBe(1);
  });
});

describe('diagrams when the frame’s theme changes', () => {
  it('are drawn again, from the same source, in the new mode', async () => {
    runtime = new RuntimePage({ html: document, withMermaid: true });
    await vi.waitFor(() => {
      expect(runtime.page.count('svg')).toBe(1);
    });

    runtime.page.setRootAttribute({ name: 'data-theme', value: 'characters' });
    runtime.page.setRootAttribute({ name: 'data-mode', value: 'dark' });

    await vi.waitFor(() => {
      expect(runtime.rendered).toHaveLength(4);
    });
    expect(runtime.initializations.map(({ darkMode }) => darkMode)).toEqual([
      false,
      true,
    ]);
    expect(runtime.rendered.slice(2)).toEqual([
      'graph TD\n  A --> B',
      'broken',
    ]);
  });

  it('keep one id each across the redraw, one no heading can have', async () => {
    runtime = new RuntimePage({ html: document, withMermaid: true });
    await vi.waitFor(() => {
      expect(runtime.page.count('svg')).toBe(1);
    });

    runtime.page.setRootAttribute({ name: 'data-mode', value: 'dark' });

    await vi.waitFor(() => {
      expect(runtime.renderIds).toHaveLength(4);
    });
    expect(runtime.renderIds).toEqual([
      'dashDiagram0',
      'dashDiagram1',
      'dashDiagram0',
      'dashDiagram1',
    ]);
  });

  it('leave a heading with the slug of a diagram alone', async () => {
    runtime = new RuntimePage({ html: document, withMermaid: true });
    await vi.waitFor(() => {
      expect(runtime.page.count('svg')).toBe(1);
    });
    runtime.page.setRootAttribute({ name: 'data-mode', value: 'dark' });
    await vi.waitFor(() => {
      expect(runtime.renderIds).toHaveLength(4);
    });

    expect(runtime.page.count('#dash-diagram-1')).toBe(1);
  });

  it('are not involved for a page without any', () => {
    runtime = new RuntimePage({
      html: '<!doctype html><html><body><p>text</p></body></html>',
      withMermaid: false,
    });

    expect(runtime.page.count('.dash-diagram-canvas')).toBe(0);
  });
});
