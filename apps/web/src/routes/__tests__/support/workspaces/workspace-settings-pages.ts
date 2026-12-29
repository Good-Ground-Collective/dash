import type { Locator, Page } from '@playwright/test';
import { z } from 'zod';

export const workspaceSettingsPagesPropsSchema = z.object({
  page: z.custom<Page>(),
  missionControl: z.url(),
});

/** The General, Budgets, New workspace and Members pages, against the stub's workspaces. */
export class WorkspaceSettingsPages {
  private readonly page: Page;
  private readonly missionControl: string;

  constructor(props: z.input<typeof workspaceSettingsPagesPropsSchema>) {
    const { page, missionControl } =
      workspaceSettingsPagesPropsSchema.parse(props);
    this.page = page;
    this.missionControl = missionControl;
  }

  async signIn(scenario: string): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/api/auth/__stub/reset`,
    );
    await this.page.request.post(
      `${this.missionControl}/api/auth/__stub/sign-in`,
    );
    await this.choose(scenario);
  }

  async choose(scenario: string): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/api/workspaces/__stub/scenario?name=${scenario}`,
    );
  }

  /** Waits for the page to hydrate before the first click, which is lost if it lands first. */
  async open(path: string): Promise<void> {
    await this.page.goto(path);
    await this.page.waitForLoadState('networkidle');
  }

  member(name: string): Locator {
    return this.page
      .getByRole('list', { name: 'Members' })
      .getByRole('listitem')
      .filter({ hasText: name });
  }

  async openActions(name: string): Promise<void> {
    await this.page
      .getByRole('button', { name: `Actions for ${name}` })
      .click();
  }

  async confirm(label: string): Promise<void> {
    await this.page
      .getByRole('alertdialog')
      .getByRole('button', { name: label, exact: true })
      .click();
  }
}
