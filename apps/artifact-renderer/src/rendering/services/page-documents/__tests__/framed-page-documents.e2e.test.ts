import { ResponseHeaders } from '@dash/artifact-origin/response-headers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PageRenderFailedError } from '#src/rendering/errors.ts';
import { BrowsedPage } from '#src/rendering/services/page-documents/__tests__/support/browsed-page.ts';
import { FramedPageDocuments } from '#src/rendering/services/page-documents/framed-page-documents.ts';
import { ChromiumPageRenderer } from '#src/rendering/services/page-renderer/chromium-page-renderer.ts';

const documents = FramedPageDocuments.fromBuiltOrigin();
const encoder = new TextEncoder();
const unbroken = 'x'.repeat(400);
const notes = `# Release notes\n\nA paragraph with **bold** words and ${unbroken}.\n\n- one\n- two\n`;
const diagram = 'graph TD\n  Start --> Finish\n';

class Documents {
  static markdown(text: string, width: number) {
    return documents.of({
      content: encoder.encode(text),
      mediaType: 'text/markdown',
      width,
    });
  }
}

let renderer: ChromiumPageRenderer;
let browsed: BrowsedPage;

beforeAll(async () => {
  renderer = new ChromiumPageRenderer({
    headers: new ResponseHeaders({ webOrigin: 'https://dash.invalid' }),
    loadTimeoutMilliseconds: 10_000,
  });
  browsed = await BrowsedPage.launch();
});

afterAll(async () => {
  await renderer.close();
  await browsed.close();
});

describe('a Markdown variant drawn through the origin’s frame', () => {
  it('shows prose, never the source text', async () => {
    const shown = await browsed.show({
      html: Documents.markdown(notes, 420).html,
      width: 420,
    });

    expect(await shown.page.locator('main.dash-prose h1').innerText()).toBe(
      'Release notes',
    );
    expect(await shown.page.locator('li').allInnerTexts()).toEqual([
      'one',
      'two',
    ]);
    expect(await shown.page.locator('strong').innerText()).toBe('bold');
    expect(await shown.page.locator('body').innerText()).not.toContain('# ');
    expect(await shown.page.locator('body').innerText()).not.toContain('**');
    await shown.close();
  });

  it('is drawn in the characters theme in light mode', async () => {
    const shown = await browsed.show({
      html: Documents.markdown(notes, 420).html,
      width: 420,
    });

    expect(
      await shown.page.locator('html').evaluate((root) => ({
        theme: root.getAttribute('data-theme'),
        mode: root.getAttribute('data-mode'),
        width: root.getAttribute('data-width'),
      })),
    ).toEqual({ theme: 'characters', mode: 'light', width: '420' });
    await shown.close();
  });

  it('does not overflow the compact viewport when a source line has no break in it', async () => {
    const drawn = await renderer.render({
      html: Documents.markdown(notes, 420).html,
      width: 'compact',
      drawsDiagrams: true,
    });

    expect(drawn.overflowPx).toBe(0);
    expect(drawn.consoleErrors).toEqual([]);
  });

  it('would overflow if the raw source were loaded as the page, which is why it is framed', async () => {
    const drawn = await renderer.render({
      html: notes,
      width: 'compact',
    });

    expect(drawn.overflowPx).toBeGreaterThan(0);
  });
});

describe('a Markdown variant with a mermaid fence', () => {
  it('draws a fenced mermaid block as a diagram with the network blocked', async () => {
    const shown = await browsed.show({
      html: Documents.markdown(
        `# Flow\n\n\`\`\`mermaid\n${diagram}\`\`\`\n`,
        1280,
      ).html,
      width: 1280,
    });

    expect(await shown.page.locator('.dash-diagram-canvas svg').count()).toBe(
      1,
    );
    expect(await shown.page.locator('.dash-diagram-error').count()).toBe(0);
    await shown.close();
  });
});

describe('a Mermaid variant drawn through the origin’s frame', () => {
  const page = () =>
    documents.of({
      content: encoder.encode(diagram),
      mediaType: 'text/vnd.mermaid',
      width: 420,
    });

  it('draws the diagram, with the labels of its nodes', async () => {
    const shown = await browsed.show({ html: page().html, width: 420 });

    expect(await shown.page.locator('.dash-diagram-canvas svg').count()).toBe(
      1,
    );
    expect(
      await shown.page.locator('.dash-diagram-canvas').innerText(),
    ).toContain('Start');
    expect(await shown.page.locator('.dash-diagram-error').count()).toBe(0);
    await shown.close();
  });

  it('is measured once drawn, and fits the compact viewport', async () => {
    const { html, drawsDiagrams } = page();

    const drawn = await renderer.render({
      html,
      width: 'compact',
      drawsDiagrams,
    });

    expect(drawsDiagrams).toBe(true);
    expect(drawn.overflowPx).toBe(0);
    expect(drawn.consoleErrors).toEqual([]);
  });
});

describe('a malformed Mermaid variant', () => {
  const broken = 'graph TD\n  Start --> [[[\n';

  it('fails the render and says the diagram failed to draw', async () => {
    const { html, drawsDiagrams } = documents.of({
      content: encoder.encode(broken),
      mediaType: 'text/vnd.mermaid',
      width: 420,
    });

    const failure = expect(
      renderer.render({ html, width: 'compact', drawsDiagrams }),
    ).rejects;

    await failure.toBeInstanceOf(PageRenderFailedError);
    await failure.toThrow('A diagram failed to draw');
  });

  it('fails a Markdown variant whose mermaid block is malformed', async () => {
    const { html, drawsDiagrams } = documents.of({
      content: encoder.encode(`# Flow\n\n\`\`\`mermaid\n${broken}\`\`\`\n`),
      mediaType: 'text/markdown',
      width: 1280,
    });

    await expect(
      renderer.render({ html, width: 'wide', drawsDiagrams }),
    ).rejects.toThrow('A diagram failed to draw');
  });

  it('still draws a valid diagram', async () => {
    const { html, drawsDiagrams } = documents.of({
      content: encoder.encode(diagram),
      mediaType: 'text/vnd.mermaid',
      width: 420,
    });

    const drawn = await renderer.render({
      html,
      width: 'compact',
      drawsDiagrams,
    });

    expect(drawn.overflowPx).toBe(0);
  });
});

describe('an HTML variant drawn through the origin’s frame', () => {
  const kitPage = `<!doctype html><html><head><title>Kit</title></head><body style="margin:0"><script>window.dash.ready();document.documentElement.setAttribute('data-saw-dash', typeof window.dash.select);</script><main class="dash-prose"><p>Styled</p></main><div style="width:900px;height:10px"></div></body></html>`;

  const page = (width: number) =>
    documents.of({
      content: encoder.encode(kitPage),
      mediaType: 'text/html',
      width,
    });

  it('calls the origin’s wrapper with the default theme frame', () => {
    const seen: unknown[] = [];
    const recording = new FramedPageDocuments({
      wrapper: {
        html: (props) => {
          seen.push(props.frame);
          return props.html;
        },
        markdown: () => '',
        mermaid: () => '',
      },
    });

    recording.of({
      content: encoder.encode('<p>hi</p>'),
      mediaType: 'text/html',
      width: 420,
    });

    expect(seen).toEqual([
      { theme: 'characters', mode: 'light', nonce: '', width: 420 },
    ]);
  });

  it('has window.dash at init and the kit applied', async () => {
    const shown = await browsed.show({ html: page(420).html, width: 420 });

    expect(
      await shown.page.locator('html').evaluate((root) => ({
        theme: root.getAttribute('data-theme'),
        saw: root.getAttribute('data-saw-dash'),
      })),
    ).toMatchObject({ theme: 'characters', saw: 'function' });
    expect(
      await shown.page.evaluate(
        "getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()",
      ),
    ).not.toBe('');
    await shown.close();
  });

  it('renders ok, not failed, and measures overflow on the framed page', async () => {
    const drawn = await renderer.render({
      html: page(420).html,
      width: 'compact',
    });

    expect(drawn.overflowPx).toBe(480);
    expect(drawn.consoleErrors).toEqual([]);
  });
});
