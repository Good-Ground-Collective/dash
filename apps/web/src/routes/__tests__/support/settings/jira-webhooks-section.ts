import { expect, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';

const changesSchema = z.object({ changes: z.array(z.string()) });

/** A register or a rotation, the two requests a row's button sends. */
const webhookChangePath = /\/api\/jira\/sites\/[\w-]+\/webhook(?:\/rotate)?$/u;

interface Change {
  page: Page;
  row: Locator;
  button: RegExp;
  progress: string;
}

/** The Webhooks panel on Settings › Jira, and what the stub was asked to change. */
export class JiraWebhooksSection {
  /**
   * Registers the site's webhook, delivers to it and rotates its secret, checking the row
   * while each change is in flight and after it.
   */
  static async verifyRegisterAndRotate(props: {
    page: Page;
    missionControl: string;
    site: string;
  }): Promise<void> {
    const { page, missionControl } = props;
    const row = JiraWebhooksSection.row(page, props.site);
    const pill = JiraWebhooksSection.pill(row);
    await expect(pill).toHaveText('Not registered');
    await expect(row).toContainText('Polling every 5 min');

    await JiraWebhooksSection.changeWhileHeld({
      page,
      row,
      button: /^Register/u,
      progress: 'Registering…',
    });
    await expect(pill).toHaveText('Receiving');
    await expect(row).toContainText('No deliveries yet');

    await page.request.post(`${missionControl}/__stub/jira-webhooks/deliver`);
    await page.reload();
    await expect(row).toContainText('Last delivery 5 minutes ago');

    await JiraWebhooksSection.changeWhileHeld({
      page,
      row,
      button: /^Rotate secret/u,
      progress: 'Rotating…',
    });
    await expect
      .poll(async () => JiraWebhooksSection.changes(props))
      .toEqual(['register', 'rotate']);
    await expect(pill).toHaveText('Receiving');
    await expect(
      row.getByRole('button', { name: /^Rotate secret/u }),
    ).toBeEnabled();
  }

  /** Registers, expecting Jira's refusal as the row's pill and the button ready again. */
  static async verifyRefusal(props: {
    page: Page;
    site: string;
    pill: string;
  }): Promise<void> {
    const row = JiraWebhooksSection.row(props.page, props.site);

    await row.getByRole('button', { name: /^Register/u }).click();

    await expect(JiraWebhooksSection.pill(row)).toHaveText(props.pill);
    await expect(row.getByRole('button', { name: /^Register/u })).toBeEnabled();
  }

  static row(page: Page, site: string): Locator {
    return page
      .getByRole('region', { name: 'Webhooks', exact: true })
      .getByRole('list', { name: 'Jira webhooks' })
      .getByRole('listitem')
      .filter({ hasText: site });
  }

  /**
   * Presses the row's button and holds its request, so the busy button can be seen. The mark on
   * the body shows the row then changed without a reload.
   */
  private static async changeWhileHeld(change: Change): Promise<void> {
    const { page, row } = change;
    const button = row.locator('[data-part="webhook-change"]');
    const held = Promise.withResolvers<void>();
    await page.route(webhookChangePath, async (route) => {
      await held.promise;
      await route.continue();
    });
    await page.evaluate(() => {
      document.body.dataset['unreloaded'] = 'true';
    });

    await row.getByRole('button', { name: change.button }).click();

    await expect(button).toContainText(change.progress);
    await expect(button).toBeDisabled();
    await expect(button).toHaveAttribute('aria-busy', 'true');

    held.resolve();
    await expect(button).toBeEnabled();
    await expect(button).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('body')).toHaveAttribute(
      'data-unreloaded',
      'true',
    );
    await page.unroute(webhookChangePath);
  }

  private static pill(row: Locator): Locator {
    return row.locator('[data-part="connection-pill"]');
  }

  private static async changes(props: {
    page: Page;
    missionControl: string;
  }): Promise<string[]> {
    const response = await props.page.request.get(
      `${props.missionControl}/__stub/jira-webhooks`,
    );
    return changesSchema.parse(await response.json()).changes;
  }
}
