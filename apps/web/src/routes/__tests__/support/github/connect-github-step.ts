import { expect, type Page } from '@playwright/test';

/** The Connect GitHub step as the person sees it. */
export class ConnectGithubStep {
  private static PAGE: Page;
  private static MISSION_CONTROL: string;

  static configure(props: { page: Page; missionControl: string }): void {
    this.PAGE = props.page;
    this.MISSION_CONTROL = props.missionControl;
  }

  static accounts(): ReturnType<Page['getByRole']> {
    return this.PAGE.getByRole('region', { name: 'GitHub accounts' });
  }

  static row(login: string): ReturnType<Page['getByRole']> {
    return ConnectGithubStep.accounts()
      .getByRole('listitem')
      .filter({ hasText: login });
  }

  /** Simulates returning to the tab and waits for the accounts response. */
  static async returnToTab(status: number): Promise<void> {
    const answered = this.PAGE.waitForResponse(
      (response) =>
        /\/integrations\/github\/accounts\?/u.test(response.url()) &&
        response.status() === status,
    );
    await this.PAGE.evaluate(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await answered;
  }

  static async expectSignedOutReload(): Promise<void> {
    let lookups = 0;
    await this.PAGE.route(
      '**/integrations/github/accounts/lookup*',
      async (route) => {
        lookups += 1;
        await route.continue();
      },
    );
    await this.PAGE.route(
      '**/integrations/github/accounts?*',
      async (route) => {
        await route.fulfill({ status: 401 });
      },
    );

    await this.returnToTab(401);
    await expect(this.accounts()).toContainText('Your Dash session ended');
    await expect(
      this.PAGE.waitForRequest('**/integrations/github/accounts/lookup*', {
        timeout: 1000,
      }),
    ).rejects.toThrow();
    expect(lookups).toBe(0);

    await this.PAGE.unroute('**/integrations/github/accounts?*');
    await this.PAGE.unroute('**/integrations/github/accounts/lookup*');
    const refreshed = this.PAGE.waitForResponse(
      '**/integrations/github/accounts/lookup*',
    );
    await this.returnToTab(200);
    await refreshed;
  }

  static async scenario(
    scenario: 'authorize' | 'linked' | 'failing',
  ): Promise<void> {
    await this.PAGE.request.post(
      `${this.MISSION_CONTROL}/integrations/github/__stub/scenario?name=${scenario}`,
    );
  }
}
