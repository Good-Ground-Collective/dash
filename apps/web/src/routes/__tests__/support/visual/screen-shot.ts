import type { Page, TestInfo } from '@playwright/test';

/** Attaches a full-page screenshot to the test report. */
export class ScreenShot {
  static async attach(props: {
    page: Page;
    name: string;
    testInfo: TestInfo;
  }): Promise<void> {
    await props.page.evaluate(async () => document.fonts.ready);
    await props.testInfo.attach(props.name, {
      body: await props.page.screenshot({
        fullPage: true,
        animations: 'disabled',
      }),
      contentType: 'image/png',
    });
  }
}
