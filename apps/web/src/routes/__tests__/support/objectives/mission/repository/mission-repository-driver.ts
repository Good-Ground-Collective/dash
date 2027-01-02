import { expect, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';
import { MissionStartDriver } from '#support/objectives/mission/mission-start-driver.ts';

const missionRepositoryDriverPropsSchema = z.object({
  page: z.custom<Page>((value) => value instanceof Object),
  missionControl: z.url(),
});

/** The repository list in the Start mission sheet's GitHub row, and what follows a pick. */
export class MissionRepositoryDriver {
  private readonly page: Page;
  private readonly missionControl: string;
  private readonly start: MissionStartDriver;

  constructor(props: z.input<typeof missionRepositoryDriverPropsSchema>) {
    const parsed = missionRepositoryDriverPropsSchema.parse(props);
    this.page = parsed.page;
    this.missionControl = parsed.missionControl;
    this.start = new MissionStartDriver(parsed);
  }

  /** Lists `acme-labs/web`, branching from `develop`, beside `acme-labs/api`. */
  async listSecondRepository(): Promise<void> {
    const response = await this.page.request.post(
      `${this.missionControl}/integrations/github/__stub/connect-second-repository`,
    );
    expect(response.ok()).toBe(true);
  }

  /** The sheet of the objective at `path`, once the list can be picked from and is checked. */
  async openSheet(path: string): Promise<void> {
    await this.start.open(path);
    await expect(this.select()).toBeEnabled();
    await expect(this.page.getByRole('status')).toHaveCount(0);
  }

  row(check: string): Locator {
    return this.start.sheet().locator(`[data-check="${check}"]`);
  }

  select(): Locator {
    return this.row('github').getByRole('combobox', { name: 'Repository' });
  }

  /** The base branch field, with the run settings that hold it opened. */
  async baseBranch(): Promise<Locator> {
    const field = this.start.sheet().getByLabel('Base branch');
    if (!(await field.isVisible())) {
      await this.start.sheet().getByText('Run settings').click();
    }
    return field;
  }

  /** The repository of the last readiness question, `undefined` when it named none. */
  async lastAsked(): Promise<string | undefined> {
    return (await this.start.received()).asked.at(-1)?.['repository'];
  }
}
