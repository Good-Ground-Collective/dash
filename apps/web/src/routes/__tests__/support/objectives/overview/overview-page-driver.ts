import type { Locator, Page } from '@playwright/test';
import { z } from 'zod';

const overviewPageDriverPropsSchema = z.object({
  page: z.custom<Page>(),
  missionControl: z.url().describe('The Mission Control stub’s address.'),
});

/** The parts of an objective's Overview tab, and where each sits. */
export class OverviewPageDriver {
  private readonly page: Page;
  private readonly missionControl: string;

  constructor(props: z.input<typeof overviewPageDriverPropsSchema>) {
    const valid = overviewPageDriverPropsSchema.parse(props);
    this.page = valid.page;
    this.missionControl = valid.missionControl;
  }

  /** Picks what the stub says is stuck. */
  async pickAttention(
    name: 'none' | 'listed' | 'short' | 'failing',
  ): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/objectives/__stub/attention?name=${name}`,
    );
  }

  rows(): Locator {
    return this.page.locator('details[data-epic]');
  }

  row(id: string): Locator {
    return this.page.locator(`details[data-epic="${id}"]`);
  }

  /** One part of every row's two-line summary, such as `.title`. */
  inSummaries(part: string): Locator {
    return this.rows().locator(`summary ${part}`);
  }

  waiting(): Locator {
    return this.page.getByRole('region', { name: 'Waiting on you' });
  }

  attention(): Locator {
    return this.page.getByRole('region', { name: 'Needs attention' });
  }

  epics(): Locator {
    return this.page.getByRole('region', { name: 'Epics' });
  }

  /** The notices that an epic's list of tickets may be short. */
  notices(): Locator {
    return this.page.getByText(/so this list may be incomplete$/u);
  }

  async boxOf(part: Locator) {
    const box = await part.boundingBox();
    if (box === null)
      throw new Error(`got no box for ${String(part)}, wanted a visible one`);
    return box;
  }

  /** How far the page scrolls sideways, in pixels. */
  async sideways(): Promise<number> {
    return this.page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }
}
