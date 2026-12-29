import { type Browser, expect, type TestInfo } from '@playwright/test';
import { ScreenShot } from '#support/visual/screen-shot.ts';

/** The pages a signed-out visitor sees, in the theme their cookies name. */
export class SignInCapture {
  static async capture(props: {
    browser: Browser;
    baseURL: string;
    theme: string;
    mode: string;
    testInfo: TestInfo;
  }): Promise<void> {
    const { browser, baseURL, theme, mode, testInfo } = props;
    const context = await browser.newContext({ baseURL });
    await context.addCookies([
      { name: 'dash-theme', value: theme, url: baseURL },
      { name: 'dash-mode', value: mode, url: baseURL },
    ]);
    const page = await context.newPage();

    await page.goto('/sign-in');
    await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

    await ScreenShot.attach({
      page,
      name: `sign-in-${theme}-${mode}.png`,
      testInfo,
    });
    await page.goto('/recover');
    await ScreenShot.attach({
      page,
      name: `recover-${theme}-${mode}.png`,
      testInfo,
    });
    await context.close();
  }
}
