import { expect, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';
import { TapTargets } from '#support/layout/tap-targets.ts';

export const statusMappingPagePropsSchema = z.object({
  page: z.custom<Page>(),
});

/** The Settings › Status mapping page as a person mapping their trackers’ statuses sees it. */
export class StatusMappingPage {
  private readonly page: Page;

  constructor(props: z.input<typeof statusMappingPagePropsSchema>) {
    this.page = statusMappingPagePropsSchema.parse(props).page;
  }

  async open(): Promise<void> {
    await this.page.goto('/settings/status-mapping');
    await expect(this.panel()).toBeVisible();
    await expect(this.panel().locator('select').first()).toBeEnabled();
  }

  panel(): Locator {
    return this.page.getByRole('region', {
      name: 'Status mapping',
      exact: true,
    });
  }

  tracker(title: string): Locator {
    return this.panel().getByRole('region', { name: title, exact: true });
  }

  row(props: { title: string; status: string }): Locator {
    return this.tracker(props.title).locator(
      `li[data-status="${props.status}"]`,
    );
  }

  async overflow(): Promise<number> {
    return this.page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }

  /** Every select, button and section toggle in the panel is a 44 px tap target. */
  async assertTapTargets(): Promise<void> {
    const controls = this.panel().locator('select, button, summary');
    expect(await controls.count()).toBeGreaterThan(0);
    for (const control of await controls.all()) {
      await TapTargets.expectTallEnough(control);
    }
  }
}
