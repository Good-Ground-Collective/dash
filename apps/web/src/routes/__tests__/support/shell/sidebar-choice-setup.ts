import type { Page } from '@playwright/test';
import { sidebarChoiceCookie } from '#lib/shell/sidebar/sidebar-choice-cookie.ts';

/** The sidebar choice as a person who has already made it brings it to a page. */
export class SidebarChoiceSetup {
  /** Sidebar specs run on both loopback names, and a cookie belongs to one. */
  static async expanded(page: Page): Promise<void> {
    await page.context().addCookies(
      ['localhost', '127.0.0.1'].map((domain) => ({
        name: sidebarChoiceCookie.name,
        value: 'expanded',
        domain,
        path: '/',
      })),
    );
  }
}
