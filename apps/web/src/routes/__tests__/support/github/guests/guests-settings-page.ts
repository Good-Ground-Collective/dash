import { expect, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';
import { TapTargets } from '#support/layout/tap-targets.ts';

const sentTokensSchema = z.object({ tokens: z.array(z.string()) });

/** Settings › GitHub as a person adding guest access to an organization sees it. */
export class GuestsSettingsPage {
  constructor(private readonly props: { page: Page; missionControl: string }) {}

  async open(): Promise<void> {
    await this.props.page.goto('/settings/integrations/github');
    await expect(this.section()).toBeVisible();
    await expect(this.addButton()).toBeEnabled();
  }

  section(): Locator {
    return this.props.page.getByRole('region', {
      name: 'Guest access',
    });
  }

  guests(): Locator {
    return this.section()
      .getByRole('list', { name: 'Guest organizations' })
      .getByRole('listitem');
  }

  addButton(): Locator {
    return this.section().getByRole('button', {
      name: 'Add token',
    });
  }

  async add(props: { organization: string; token: string }): Promise<void> {
    await this.section()
      .getByLabel('Organization', { exact: true })
      .fill(props.organization);
    await this.section().getByLabel('Token', { exact: true }).fill(props.token);
    await this.addButton().click();
  }

  async overflow(): Promise<number> {
    return this.props.page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
  }

  async sentTokens(): Promise<string[]> {
    const response = await this.props.page.request.get(
      `${this.props.missionControl}/__stub/github-guests`,
    );
    return sentTokensSchema.parse(await response.json()).tokens;
  }

  /** Every control in the section is at least 44 px tall, the tap target. */
  async assertTapTargets(): Promise<void> {
    const controls = this.section().locator(
      'a, button, input:not([type="hidden"])',
    );
    for (const control of await controls.all()) {
      await TapTargets.expectTallEnough(control);
    }
  }
}
