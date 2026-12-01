import { expect, type Locator, type Page } from '@playwright/test';

/** Checks a link wears the app's ink, not the browser's blue or visited purple. */
export class LinkStyle {
  /** The link is the page's ink colour in light and in dark, then the page is put back to light. */
  static async expectAppInk(props: {
    page: Page;
    link: Locator;
  }): Promise<void> {
    const { page, link } = props;
    for (const mode of ['light', 'dark']) {
      await page.evaluate((chosen) => {
        document.documentElement.dataset['mode'] = chosen;
      }, mode);
      const [linkColor, inkColor] = await Promise.all([
        link.evaluate((element) => getComputedStyle(element).color),
        page.evaluate(() => getComputedStyle(document.documentElement).color),
      ]);
      expect(linkColor, `link colour in ${mode}`).toBe(inkColor);
    }
    await page.evaluate(() => {
      document.documentElement.dataset['mode'] = 'light';
    });
  }
}
