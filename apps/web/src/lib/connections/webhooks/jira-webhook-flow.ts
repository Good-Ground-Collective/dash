import { z } from 'zod';
import type { JiraSiteWebhook } from '#lib/api/jira-sites/jira-site-contracts.ts';
import type { JiraSiteWebhookChanges } from '#lib/api/jira-sites/jira-sites.ts';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import type { PillState } from '#lib/connections/connection-states.ts';
import { WebhookStates } from '#lib/connections/webhooks/webhook-states.ts';

/**
 * One site's webhook row. `not-yours` is a site another person added, which gets no row.
 * `webhook` is null when it couldn't be read, and `refusal` is what the last call answered.
 */
export type JiraWebhookRow =
  | { kind: 'not-yours' }
  | {
      kind: 'shown';
      webhook: JiraSiteWebhook | null;
      refusal: PillState | null;
    };

export const jiraWebhookFlowPropsSchema = z.object({
  webhooks: z.custom<JiraSiteWebhookChanges>(),
});

export type JiraWebhookFlowProps = z.input<typeof jiraWebhookFlowPropsSchema>;

/**
 * Answered on a rotation when Jira or Dash no longer holds the webhook, so it is registered anew.
 */
const goneCodes = new Set(['JIRA_SITE_REFUSED', 'JIRA_WEBHOOK_NOT_REGISTERED']);

/** Reads and changes the webhooks of the person's Jira sites. */
export class JiraWebhookFlow {
  private readonly webhooks: JiraSiteWebhookChanges;

  constructor(props: JiraWebhookFlowProps) {
    this.webhooks = jiraWebhookFlowPropsSchema.parse(props).webhooks;
  }

  async read(props: { siteId: string }): Promise<JiraWebhookRow> {
    return this.attempt({
      before: null,
      run: async () => this.webhooks.webhook(props),
    });
  }

  /** Rotates a registered webhook's secret, and registers one that isn't. */
  async change(props: {
    siteId: string;
    webhook: JiraSiteWebhook;
  }): Promise<JiraWebhookRow> {
    const { siteId, webhook } = props;
    return this.attempt({
      before: webhook,
      run: async () =>
        webhook.registered
          ? this.webhooks.rotateWebhook({ siteId })
          : this.webhooks.registerWebhook({ siteId }),
    });
  }

  private async attempt(props: {
    before: JiraSiteWebhook | null;
    run: () => Promise<JiraSiteWebhook>;
  }): Promise<JiraWebhookRow> {
    try {
      return { kind: 'shown', webhook: await props.run(), refusal: null };
    } catch (error) {
      const refused = error instanceof MissionControlError ? error : null;
      const code = refused?.code ?? '';
      if (code === 'JIRA_SITE_NOT_FOUND') return { kind: 'not-yours' };
      if (props.before?.registered === true && goneCodes.has(code)) {
        return {
          kind: 'shown',
          webhook: { registered: false },
          refusal: null,
        };
      }
      return {
        kind: 'shown',
        webhook: props.before,
        refusal: WebhookStates.refusal(refused),
      };
    }
  }
}
