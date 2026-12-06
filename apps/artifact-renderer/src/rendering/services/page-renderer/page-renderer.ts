import type { RenderWidth } from '#src/rendering/definitions/render-viewports/render-viewports.ts';

/** What drawing a page produced. */
export interface PageRender {
  /** How many pixels wider than the viewport the document is, never below zero. */
  overflowPx: number;
  /** A PNG of the viewport. */
  png: Uint8Array;
  /** What the page logged as errors while it loaded, including requests that were blocked. */
  consoleErrors: string[];
}

export interface PageRenderer {
  /** Draws `html` in a fresh browser context at the width, with every network request blocked. Throws `PageRenderFailedError` when the page does not load in time, throws, or crashes the browser tab, and `BrowserUnavailableError` when no browser can be started. */
  render(props: { html: string; width: RenderWidth }): Promise<PageRender>;
  /** Closes the browser. */
  close(): Promise<void>;
}
