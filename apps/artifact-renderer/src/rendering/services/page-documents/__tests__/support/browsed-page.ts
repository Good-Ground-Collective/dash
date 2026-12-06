import { type Browser, chromium } from 'playwright-core';

/** A page held open in a real Chromium with every request aborted, as the renderer loads it, so a test can look at what the page came to show. */
export class BrowsedPage {
  private readonly browser: Browser;

  private constructor(browser: Browser) {
    this.browser = browser;
  }

  /** Loads `html` at `width` and waits until every diagram is drawn or has shown why it could not be. */
  async show(props: { html: string; width: number }) {
    const context = await this.browser.newContext({
      viewport: { width: props.width, height: 800 },
    });
    await context.route('**/*', (route) => route.abort('blockedbyclient'));
    const page = await context.newPage();
    await page.setContent(props.html, { waitUntil: 'load' });
    await page.waitForFunction(
      "document.querySelectorAll('.dash-diagram-canvas:empty').length === 0",
    );
    return {
      page,
      close: () => context.close(),
    };
  }

  async close(): Promise<void> {
    await this.browser.close();
  }

  static async launch(): Promise<BrowsedPage> {
    return new BrowsedPage(await chromium.launch({ headless: true }));
  }
}
