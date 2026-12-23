import { expect, type Page } from '@playwright/test';
import { sampleAccounts } from '#support/visual/sample-accounts.ts';
import { StubSwitches } from './stub-switches.ts';
import type { SwitchOptions } from './switch-options.ts';

/** Fills every page the shell is checked against: a page showing nothing, an error or a spinner would fit at any width. */
export class SweptStubs {
  static async fill(props: {
    page: Page;
    missionControl: string;
  }): Promise<void> {
    const { page } = props;
    const post = async (path: string, options?: SwitchOptions) =>
      StubSwitches.post({ ...props, path, options });

    for (const path of [
      '/api/auth/__stub/reset',
      '/api/auth/__stub/sign-in',
      '/integrations/github/__stub/scenario?name=linked',
      '/integrations/github/__stub/feed?name=populated',
      '/objectives/__stub/scenario?name=populated',
      '/objectives/__stub/activity?name=published',
      '/objectives/__stub/mission?name=initiative',
      '/briefing/__stub/scenario?name=ready',
      '/api/needs-you/__stub/scenario?name=asks',
      '/api/agents/__stub/scenario?name=several',
      '/api/benches/__stub/report?name=busy',
      '/api/claude-tokens/__stub/scenario?name=lent',
    ]) {
      await post(path);
    }

    for (const account of sampleAccounts) {
      await post('/api/auth/service-accounts/create', {
        data: {
          ...account,
          description: `${account.name} on the desk`,
          scopes: ['heartbeat:write'],
        },
      });
    }
    await post('/api/agent-profiles', {
      data: {
        name: 'Night shift reviewer for the synthetic engineering platform',
        plugins: ['flight-rules@flight-rules'],
      },
    });
    await post('/api/auth/__stub/device-tokens', {
      data: {
        devices: [
          { name: 'Ada’s iPhone', platform: 'ios', lastUsedAt: null },
          { name: 'Spare phone', platform: 'ios', lastUsedAt: null },
        ],
      },
    });
    await post('/api/auth/passkey/verify-registration', {
      data: { response: { id: 'this-computer' }, name: 'This computer' },
    });
    await post('/api/jira/sites', {
      data: {
        site: 'acme-synthetic-engineering-platform',
        email: 'ada@example.com',
        token: 'synthetic-token-abcd',
      },
    });
    await SweptStubs.turnOnSummaries(props);
    await SweptStubs.addTicketLink(page);
  }

  private static async turnOnSummaries(props: {
    page: Page;
    missionControl: string;
  }): Promise<void> {
    const reply = await props.page.request.put(
      `${props.missionControl}/summaries/settings`,
      { data: { enabled: true } },
    );
    expect(reply.ok()).toBe(true);
  }

  /** Added as a person would, since the rule belongs to a connection the page knows. */
  private static async addTicketLink(page: Page): Promise<void> {
    await page.goto('/settings/ticket-links');
    const connection = page.getByRole('region', {
      name: 'acme-labs',
      exact: true,
    });
    await connection.getByLabel('Ticket prefix').fill('PLATFORM_');
    await connection
      .getByLabel('Ticket address')
      .fill(
        'https://acme-synthetic-engineering-platform.atlassian.net/browse/PLATFORM_<num>',
      );
    await connection.getByRole('button', { name: 'Add ticket link' }).click();
    await expect(connection.getByRole('list')).toContainText('PLATFORM_');
  }
}
