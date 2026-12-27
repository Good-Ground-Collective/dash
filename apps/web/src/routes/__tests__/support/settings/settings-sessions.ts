import type { Browser, Page } from '@playwright/test';

/** Browser sessions the Settings › GitHub e2e tests open beside the main page. */
export class SettingsSessions {
  /**
   * Opens Settings in a fresh context signed in as the same person.
   * `status` makes the token-status GET answer with it; every other call passes through.
   */
  static async openFresh(props: {
    browser: Browser;
    baseURL: string | undefined;
    signedIn: Page;
    status?: number;
    javaScript?: boolean;
  }): Promise<Page> {
    const context = await props.browser.newContext({
      baseURL: props.baseURL ?? '',
      javaScriptEnabled: props.javaScript ?? true,
      storageState: await props.signedIn.context().storageState(),
    });
    await context.route('**/api/connections/*/projects-token', async (route) =>
      props.status !== undefined && route.request().method() === 'GET'
        ? route.fulfill({ status: props.status, body: '{}' })
        : route.continue(),
    );
    const opened = await context.newPage();
    await opened.goto('/settings/integrations/github');
    return opened;
  }

  /** How far the page scrolls sideways, in pixels. */
  static async overflow(page: Page): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }
}
