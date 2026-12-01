import type { Page } from '@playwright/test';

/** The number the Needs you bubble shows, so other pages can be held to it. */
export class BubbleCount {
  static async read(page: Page): Promise<string> {
    const label = await page
      .getByRole('button', { name: /^Needs you, \d+ waiting$/u })
      .getAttribute('aria-label');
    return /\d+/u.exec(label ?? '')?.[0] ?? '';
  }
}
