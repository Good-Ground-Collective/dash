import { expect, type Locator, type Page } from '@playwright/test';
import { TapTargets } from '#support/layout/tap-targets.ts';

/** The Settings › Status mapping page as a person mapping their trackers’ statuses sees it. */
export class StatusMappingPage {
  /** The page every method works unless given another. */
  static PAGE: Page;

  static async open(page: Page = StatusMappingPage.PAGE): Promise<void> {
    await page.goto('/settings/status-mapping');
    await expect(StatusMappingPage.panel(page)).toBeVisible();
    await expect(
      StatusMappingPage.panel(page).locator('select').first(),
    ).toBeEnabled();
  }

  static panel(page: Page = StatusMappingPage.PAGE): Locator {
    return page.getByRole('region', { name: 'Status mapping', exact: true });
  }

  static tracker(title: string, page: Page = StatusMappingPage.PAGE): Locator {
    return StatusMappingPage.panel(page).getByRole('region', {
      name: title,
      exact: true,
    });
  }

  static row(props: { title: string; status: string; page?: Page }): Locator {
    return StatusMappingPage.tracker(props.title, props.page).locator(
      `li[data-status="${props.status}"]`,
    );
  }

  static async overflow(page: Page): Promise<number> {
    return page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }

  /** Every select, button and section toggle in the panel is a 44 px tap target. */
  static async assertTapTargets(page: Page): Promise<void> {
    const controls = StatusMappingPage.panel(page).locator(
      'select, button, summary',
    );
    expect(await controls.count()).toBeGreaterThan(0);
    for (const control of await controls.all()) {
      await TapTargets.expectTallEnough(control);
    }
  }
}
