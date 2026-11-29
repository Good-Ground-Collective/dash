import type { Page } from '@playwright/test';

/** The Connect GitHub step as the person sees it. */
export class ConnectGithubStep {
  private readonly page: Page;
  private readonly missionControl: string;

  constructor(props: { page: Page; missionControl: string }) {
    this.page = props.page;
    this.missionControl = props.missionControl;
  }

  accounts(): ReturnType<Page['getByRole']> {
    return this.page.getByRole('region', { name: 'GitHub accounts' });
  }

  row(login: string): ReturnType<Page['getByRole']> {
    return this.accounts().getByRole('listitem').filter({ hasText: login });
  }

  /** Simulates returning to the tab and waits for the accounts response. */
  async returnToTab(status: number): Promise<void> {
    const answered = this.page.waitForResponse(
      (response) =>
        /\/integrations\/github\/accounts\?/u.test(response.url()) &&
        response.status() === status,
    );
    await this.page.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await answered;
  }

  async scenario(scenario: 'authorize' | 'linked' | 'failing'): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/integrations/github/__stub/scenario?name=${scenario}`,
    );
  }
}
