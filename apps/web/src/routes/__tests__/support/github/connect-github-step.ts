import { expect, type Page, type Request } from '@playwright/test';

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

  /**
   * Runs the reload and asserts no organisation lookup was sent during it or
   * in the quiet second after it settled. Requests are recorded from before
   * the reload starts, and the timed wait only begins once `reload` resolves,
   * so a slow accounts response cannot let the check pass without looking. The
   * request listener is the only detector, so a failure lists the lookup URLs.
   */
  async expectNoLookups(reload: () => Promise<void>): Promise<void> {
    const lookups: string[] = [];
    const onRequest = (request: Request): void => {
      if (request.url().includes('/accounts/lookup')) {
        lookups.push(request.url());
      }
    };
    this.page.on('request', onRequest);
    try {
      await reload();
      await this.page.waitForTimeout(1000);
      expect(lookups).toEqual([]);
    } finally {
      this.page.off('request', onRequest);
    }
  }

  async scenario(scenario: 'authorize' | 'linked' | 'failing'): Promise<void> {
    await this.page.request.post(
      `${this.missionControl}/integrations/github/__stub/scenario?name=${scenario}`,
    );
  }
}
