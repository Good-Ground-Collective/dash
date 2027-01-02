import { expect, type Locator, type Page } from '@playwright/test';
import { z } from 'zod';

import { ConnectionControlsVisitor } from '#support/connections/connection-controls-visitor.ts';
import type { JiraAgentAccessScenario } from '#support/jira/jira-agent-access-stub.ts';

const sentSchema = z.object({
  requests: z.array(z.string()),
  secrets: z.array(z.string()),
});

export const jiraAgentAccessPagePropsSchema = z.object({
  page: z.custom<Page>(),
  missionControl: z.url(),
});

/** Settings › Jira's Agent access panel, and what the stub holds behind it. */
export class JiraAgentAccessPage {
  private readonly page: Page;
  private readonly missionControl: string;
  private readonly visitor: ConnectionControlsVisitor;

  constructor(props: z.input<typeof jiraAgentAccessPagePropsSchema>) {
    const parsed = jiraAgentAccessPagePropsSchema.parse(props);
    this.page = parsed.page;
    this.missionControl = parsed.missionControl;
    this.visitor = new ConnectionControlsVisitor(parsed);
  }

  async signIn(): Promise<void> {
    await this.visitor.signIn(this.page, { github: 'linked' });
  }

  /** Connects `sites`, each by its name, and sets what the stub holds for agents. */
  async arrange(props: {
    sites: string[];
    scenario?: JiraAgentAccessScenario;
  }): Promise<void> {
    for (const site of props.sites) {
      await this.page.request.post(`${this.missionControl}/api/jira/sites`, {
        data: { site, email: 'dev@example.com', token: 'synthetic-token' },
      });
    }
    await this.page.request.post(
      `${this.missionControl}/__stub/jira-agent-access`,
      { data: props.scenario ?? {} },
    );
  }

  async open(role: 'owner' | 'member' = 'owner'): Promise<void> {
    await this.visitor.open(this.page, role, '/settings/integrations/jira');
  }

  async sent(): Promise<z.output<typeof sentSchema>> {
    const response = await this.page.request.get(
      `${this.missionControl}/__stub/jira-agent-access`,
    );
    return sentSchema.parse(await response.json());
  }

  panel(): Locator {
    return this.page.getByRole('region', { name: 'Agent access' });
  }

  site(name: string): Locator {
    return this.panel().getByRole('group', {
      name: `${name}.atlassian.net`,
      exact: true,
    });
  }

  row(site: string, login: 'Dash app' | 'Service account'): Locator {
    return this.site(site).getByRole('group', { name: login, exact: true });
  }

  pill(site: string, login: 'Dash app' | 'Service account'): Locator {
    return this.row(site, login).locator('[data-tone]');
  }

  async expectPills(
    site: string,
    pills: { app: string; account: string },
  ): Promise<void> {
    await expect(this.pill(site, 'Dash app')).toHaveText(pills.app);
    await expect(this.pill(site, 'Service account')).toHaveText(pills.account);
  }

  async fill(site: string, secret: string): Promise<void> {
    const row = this.row(site, 'Service account');
    await row.getByLabel('Client ID').fill('synthetic-client');
    await row.getByLabel('Client secret').fill(secret);
  }

  async expectNoSidewaysScroll(): Promise<void> {
    const overflow = await this.page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  }
}
