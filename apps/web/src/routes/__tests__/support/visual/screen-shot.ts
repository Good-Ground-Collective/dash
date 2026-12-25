import type { Locator, Page, TestInfo } from '@playwright/test';

/** Hides the shell's sticky top bar or sidebar and its floating chip, which would otherwise be painted over a part captured below them. */
const floatingChrome =
  '.shell > .sidebar, .topbar, .needs-you { visibility: hidden !important; }';

/** Attaches screenshots to the test report. */
export class ScreenShot {
  /** Attaches a full-page screenshot. */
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

  /** Attaches what the window shows, such as an open menu or sheet, and keeps a copy in the test's output folder. */
  static async attachWindow(props: {
    page: Page;
    name: string;
    testInfo: TestInfo;
  }): Promise<void> {
    await props.page.evaluate(async () => document.fonts.ready);
    const path = props.testInfo.outputPath(props.name);
    await props.page.screenshot({ path, animations: 'disabled' });
    await props.testInfo.attach(props.name, {
      path,
      contentType: 'image/png',
    });
  }

  /** Attaches a screenshot of one part of the page, such as a panel, without the shell's floating chrome over it. */
  static async attachPart(props: {
    part: Locator;
    name: string;
    testInfo: TestInfo;
  }): Promise<void> {
    await props.part.page().evaluate(async () => document.fonts.ready);
    await props.testInfo.attach(props.name, {
      body: await props.part.screenshot({
        animations: 'disabled',
        style: floatingChrome,
      }),
      contentType: 'image/png',
    });
  }
}
