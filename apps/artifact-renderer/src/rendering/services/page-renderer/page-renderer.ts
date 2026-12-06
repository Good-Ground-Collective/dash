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
  /** Draws `html` in a fresh browser context at the width, with every network request blocked, and for a page that `drawsDiagrams`, once each diagram is drawn or has shown why it could not be. Throws `PageRenderFailedError` when the page does not load in time, throws, crashes the browser tab, has a diagram that fails to draw, or draws a picture too large for Mission Control to accept, and `BrowserUnavailableError` when no browser can be started. */
  render(props: {
    html: string;
    width: RenderWidth;
    drawsDiagrams?: boolean;
  }): Promise<PageRender>;
  /** Closes the browser. */
  close(): Promise<void>;
}
