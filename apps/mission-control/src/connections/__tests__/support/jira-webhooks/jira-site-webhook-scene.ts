import { expect } from 'vitest';
import { z } from 'zod';

import {
  adaId,
  baseUrl,
  ConnectionsHarness,
} from '#src/connections/__tests__/support/connections-harness.ts';
import {
  fakeJiraEmail,
  fakeJiraSite,
  fakeJiraToken,
} from '#src/connections/__tests__/support/jira-site-support.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

const jiraSiteWebhookScenePropsSchema = z.object({
  harness: z.custom<ConnectionsHarness>(),
  app: z.custom<ZodFastifyInstance>(),
  siteId: z.string().min(1),
});

/** Ada's Jira site over a running module, and the calls about its webhook. */
export class JiraSiteWebhookScene {
  readonly harness: ConnectionsHarness;
  readonly siteId: string;
  private readonly app: ZodFastifyInstance;

  private constructor(props: z.input<typeof jiraSiteWebhookScenePropsSchema>) {
    const parsed = jiraSiteWebhookScenePropsSchema.parse(props);
    this.harness = parsed.harness;
    this.app = parsed.app;
    this.siteId = parsed.siteId;
  }

  state(props: { userId?: string; siteId?: string } = {}) {
    return this.app.inject({
      url: this.url(props.siteId),
      headers: ConnectionsHarness.cookie(props.userId ?? adaId),
    });
  }

  register(props: { userId?: string; siteId?: string } = {}) {
    return this.app.inject({
      method: 'POST',
      url: this.url(props.siteId),
      headers: ConnectionsHarness.cookie(props.userId ?? adaId),
    });
  }

  rotate(props: { userId?: string; siteId?: string } = {}) {
    return this.app.inject({
      method: 'POST',
      url: `${this.url(props.siteId)}/rotate`,
      headers: ConnectionsHarness.cookie(props.userId ?? adaId),
    });
  }

  /** The one stored webhook, with its secret opened. */
  async stored() {
    const [row] = [...this.harness.jiraWebhookRows.rows.values()];
    const opened = await this.harness.jiraWebhookVault.open({
      hookId: row?.hookId ?? '',
    });
    return { row, secret: opened?.secret };
  }

  callbackUrl(hookId: string | undefined): string {
    return `${baseUrl}/integrations/jira/webhooks/${hookId}`;
  }

  async stop(): Promise<void> {
    await this.harness.stop();
  }

  private url(siteId: string = this.siteId): string {
    return `/api/jira/sites/${siteId}/webhook`;
  }

  static async started(): Promise<JiraSiteWebhookScene> {
    const harness = new ConnectionsHarness();
    const app = await harness.start();
    const added = await app.inject({
      method: 'POST',
      url: '/api/jira/sites',
      headers: ConnectionsHarness.cookie(adaId),
      payload: {
        site: fakeJiraSite,
        email: fakeJiraEmail,
        token: fakeJiraToken,
      },
    });
    expect(added.statusCode, added.body).toBe(201);
    return new JiraSiteWebhookScene({
      harness,
      app,
      siteId: added.json<{ id: string }>().id,
    });
  }
}
