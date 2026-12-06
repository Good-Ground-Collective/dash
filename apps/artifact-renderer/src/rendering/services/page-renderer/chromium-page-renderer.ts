import { type Browser, type Page, type Route, chromium } from 'playwright-core';
import { z } from 'zod';

import { renderLimits } from '#src/rendering/definitions/render-limits/render-limits.ts';
import {
  type RenderWidth,
  renderViewports,
} from '#src/rendering/definitions/render-viewports/render-viewports.ts';
import {
  BrowserUnavailableError,
  PageRenderFailedError,
} from '#src/rendering/errors.ts';
import type {
  PageRender,
  PageRenderer,
} from '#src/rendering/services/page-renderer/page-renderer.ts';

/** The origin's response headers, as served for a framed document. */
interface DocumentHeaders {
  forResponse(): Record<string, string>;
}

const documentUrl = 'https://artifact.invalid/document';

const chromiumPageRendererPropsSchema = z.object({
  headers: z
    .custom<DocumentHeaders>()
    .describe(
      'The artifact origin headers each document is served with, its Content-Security-Policy included.',
    ),
  loadTimeoutMilliseconds: z
    .number()
    .int()
    .min(1)
    .default(10_000)
    .describe('How long loading, fonts and the screenshot may each take.'),
  renderTimeoutMilliseconds: z
    .number()
    .int()
    .min(1)
    .default(60_000)
    .describe(
      'How long one page may take from start to finish, script the page runs while it is measured included.',
    ),
  maxPngBytes: z
    .number()
    .int()
    .min(1)
    .default(renderLimits.maxPngBytes)
    .describe('The largest picture that is reported rather than failed.'),
  rendersPerBrowser: z
    .number()
    .int()
    .min(1)
    .default(100)
    .describe(
      'How many pages one browser draws before a fresh one replaces it, so a leak never grows without end.',
    ),
});

const overflowSchema = z
  .number()
  .transform((value) =>
    Math.min(renderLimits.maxOverflowPixels, Math.max(0, Math.round(value))),
  );

const maxReportedErrors = 5;

const diagramFailed = "document.querySelector('.dash-diagram-error') !== null";

/** The artifact origin's document runtime swaps each Mermaid block for an empty `.dash-diagram-canvas` and fills it with the drawing, or with why it failed, so a page is drawn once none is empty. */
const diagramsDrawn =
  "document.querySelectorAll('.dash-diagram-canvas:empty').length === 0";

/**
 * Draws pages in headless Chromium without its own sandbox, by decision: the container it runs in is the boundary, with every capability dropped, no new privileges, a non-root user and every request blocked. Each page gets a context of its own, so nothing is shared between artifacts. The document is served under the headers the artifact origin sends, its Content-Security-Policy and `sandbox` included, so a script the live page would refuse fails here too, and every other request the page makes is aborted, so what it draws is only what the file holds. The browser's own resolver is also told no host exists, which stops what routing cannot see, such as sockets.
 */
export class ChromiumPageRenderer implements PageRenderer {
  private readonly props: z.output<typeof chromiumPageRendererPropsSchema>;
  private current: { browser: Browser; renders: number } | null = null;

  constructor(props: z.input<typeof chromiumPageRendererPropsSchema>) {
    this.props = chromiumPageRendererPropsSchema.parse(props);
  }

  async render(props: {
    html: string;
    width: RenderWidth;
    drawsDiagrams?: boolean;
  }): Promise<PageRender> {
    const browser = await this.browser();
    const viewport = renderViewports[props.width];
    const context = await browser.newContext({
      viewport,
      serviceWorkers: 'block',
      acceptDownloads: false,
      deviceScaleFactor: 1,
    });
    const drawing = this.draw({
      context,
      html: props.html,
      drawsDiagrams: props.drawsDiagrams ?? false,
    });
    const outcome = await ChromiumPageRenderer.within({
      promise: drawing,
      milliseconds: this.props.renderTimeoutMilliseconds,
    });
    const closed = await ChromiumPageRenderer.within({
      promise: context.close().catch(() => undefined),
      milliseconds: this.props.loadTimeoutMilliseconds,
    });
    if (!closed.settled) {
      await this.close();
    }
    if (!outcome.settled) {
      drawing.catch(() => undefined);
      throw new PageRenderFailedError({
        message: `The page did not finish drawing within ${String(this.props.renderTimeoutMilliseconds / 1000)} s.`,
      });
    }
    return drawing;
  }

  async close(): Promise<void> {
    const { current } = this;
    this.current = null;
    await current?.browser.close().catch(() => undefined);
  }

  private async draw(props: {
    context: Awaited<ReturnType<Browser['newContext']>>;
    html: string;
    drawsDiagrams: boolean;
  }): Promise<PageRender> {
    const { context } = props;
    const timeout = this.props.loadTimeoutMilliseconds;
    const consoleErrors: string[] = [];
    const thrown: string[] = [];
    try {
      await context.route('**/*', (route) =>
        this.serve({ route, html: props.html }),
      );
      const page = await context.newPage();
      page.on('console', (message) => {
        if (message.type() === 'error') {
          consoleErrors.push(message.text());
        }
      });
      page.on('pageerror', (error) => {
        thrown.push(error.message);
      });

      await page.goto(documentUrl, { waitUntil: 'load', timeout });
      await page.waitForFunction("document.fonts.status === 'loaded'", null, {
        timeout,
      });
      if (props.drawsDiagrams) {
        await page.waitForFunction(diagramsDrawn, null, { timeout });
      }
      const overflowPx = overflowSchema.parse(
        await page.evaluate(
          'document.documentElement.scrollWidth - document.documentElement.clientWidth',
        ),
      );
      await ChromiumPageRenderer.failOnBrokenDiagram({
        page,
        drawsDiagrams: props.drawsDiagrams,
      });
      const png = await page.screenshot({ type: 'png', timeout });
      this.failOnOversizedPicture(png);
      ChromiumPageRenderer.failOnThrown(thrown);
      return { overflowPx, png, consoleErrors };
    } catch (cause) {
      if (cause instanceof PageRenderFailedError) {
        throw cause;
      }
      const reason =
        cause instanceof Error ? cause.message.split('\n')[0] : 'unknown error';
      throw new PageRenderFailedError({
        message: ChromiumPageRenderer.summary({
          prefix: `The page could not be drawn (${reason ?? 'unknown error'})`,
          errors: [...thrown, ...consoleErrors],
        }),
        cause,
      });
    }
  }

  private serve(props: { route: Route; html: string }): Promise<void> {
    const { route } = props;
    const request = route.request();
    if (request.url() === documentUrl && request.method() === 'GET') {
      return route.fulfill({
        status: 200,
        headers: {
          ...this.props.headers.forResponse(),
          'content-type': 'text/html; charset=utf-8',
        },
        body: props.html,
      });
    }
    return route.abort('blockedbyclient');
  }

  private failOnOversizedPicture(png: Uint8Array): void {
    if (png.byteLength > this.props.maxPngBytes) {
      throw new PageRenderFailedError({
        message: `The page is too detailed to show as a thumbnail: its picture is ${(png.byteLength / 1024 / 1024).toFixed(1)} MB and the limit is ${(this.props.maxPngBytes / 1024 / 1024).toFixed(1)} MB.`,
      });
    }
  }

  private async browser(): Promise<Browser> {
    const { current } = this;
    if (
      current !== null &&
      current.browser.isConnected() &&
      current.renders < this.props.rendersPerBrowser
    ) {
      current.renders += 1;
      return current.browser;
    }

    await this.close();
    try {
      const browser = await chromium.launch({
        headless: true,
        chromiumSandbox: false,
        args: ['--host-resolver-rules=MAP * ~NOTFOUND'],
      });
      this.current = { browser, renders: 1 };
      return browser;
    } catch (cause) {
      throw new BrowserUnavailableError({ cause });
    }
  }

  /** Waits for `promise` for at most `milliseconds`, and says whether it settled in time, without waiting on it after that. */
  private static async within(props: {
    promise: Promise<unknown>;
    milliseconds: number;
  }): Promise<{ settled: boolean }> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<{ settled: boolean }>((resolve) => {
      timer = setTimeout(() => resolve({ settled: false }), props.milliseconds);
    });
    const settled = props.promise.then(
      () => ({ settled: true }),
      () => ({ settled: true }),
    );
    try {
      return await Promise.race([settled, late]);
    } finally {
      clearTimeout(timer);
    }
  }

  private static async failOnBrokenDiagram(props: {
    page: Page;
    drawsDiagrams: boolean;
  }): Promise<void> {
    if (props.drawsDiagrams && (await props.page.evaluate(diagramFailed))) {
      throw new PageRenderFailedError({
        message: ChromiumPageRenderer.summary({
          prefix: 'A diagram failed to draw',
          errors: await props.page
            .locator('.dash-diagram-error')
            .allInnerTexts(),
        }),
      });
    }
  }

  private static failOnThrown(thrown: string[]): void {
    if (thrown.length > 0) {
      throw new PageRenderFailedError({
        message: ChromiumPageRenderer.summary({
          prefix: 'The page threw',
          errors: thrown,
        }),
      });
    }
  }

  private static summary(props: { prefix: string; errors: string[] }): string {
    const listed = props.errors.slice(0, maxReportedErrors).join('; ');
    const text = listed === '' ? props.prefix : `${props.prefix}: ${listed}`;
    return text.length > 300 ? `${text.slice(0, 299)}…` : text;
  }
}
