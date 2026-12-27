import { expect, type Locator, type Page } from '@playwright/test';

/** The Webhooks panel on Settings › GitHub, and the stub's switch for what GitHub delivered. */
export class GithubWebhooksSection {
  /**
   * Opens the page and checks the panel with a delivery, then with none, which it puts back.
   */
  static async verify(props: {
    page: Page;
    missionControl: string;
  }): Promise<void> {
    const { page } = props;
    await page.goto('/settings/integrations/github');
    await GithubWebhooksSection.expectReceiving(page);
    await GithubWebhooksSection.expectQuiet(props);
  }

  private static async expectReceiving(page: Page): Promise<void> {
    const panel = GithubWebhooksSection.panel(page);
    await expect(GithubWebhooksSection.pill(page)).toHaveText('Receiving');
    await expect(panel).toContainText('Last delivery 5 minutes ago');
    await expect(
      panel.getByRole('link', { name: 'App settings' }),
    ).toHaveAttribute('href', 'https://github.com/apps/dash-synthetic');
  }

  private static async expectQuiet(props: {
    page: Page;
    missionControl: string;
  }): Promise<void> {
    const { page, missionControl } = props;
    const choose = async (name: 'recent' | 'none') =>
      page.request.post(
        `${missionControl}/api/github/webhook/__stub?name=${name}`,
      );

    await choose('none');
    await page.reload();
    await expect(GithubWebhooksSection.pill(page)).toHaveText(
      'No deliveries yet',
    );
    await expect(GithubWebhooksSection.panel(page)).not.toContainText(
      'Last delivery',
    );
    await choose('recent');
  }

  private static panel(page: Page): Locator {
    return page.getByRole('region', { name: 'Webhooks', exact: true });
  }

  private static pill(page: Page): Locator {
    return GithubWebhooksSection.panel(page).locator(
      '[data-part="connection-pill"]',
    );
  }
}
