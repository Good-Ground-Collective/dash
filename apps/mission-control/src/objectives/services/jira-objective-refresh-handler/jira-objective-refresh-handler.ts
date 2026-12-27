import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import {
  type DispatchedDelivery,
  type WebhookEventHandler,
  webhookStepRetries,
} from '#src/connections/contracts/webhook-events.ts';
import type { JiraSiteWebhookRepository } from '#src/connections/repositories/jira-site-webhooks/jira-site-webhook-repository.ts';
import type { ObjectiveReconcile } from '#src/objectives/services/objective-reconcile/objective-reconcile.ts';
import type { ObjectiveReconcileWorkflows } from '#src/objectives/services/objective-reconcile-workflows/objective-reconcile-workflows.ts';

const jiraObjectiveRefreshHandlerPropsSchema = z.object({
  event: z.string().min(1),
  webhooks: z.custom<Pick<JiraSiteWebhookRepository, 'findByHook'>>(),
  reconcile: z.custom<Pick<ObjectiveReconcile, 'connectionIdsOfJiraSite'>>(),
  workflows: z.custom<Pick<ObjectiveReconcileWorkflows, 'requestRefresh'>>(),
});

/**
 * Asks for a fresh read of every connection on a Jira site when the site reports a changed issue.
 * One site can belong to several workspaces, so the workspace and site come from the webhook
 * that received the delivery, whose id starts the delivery's id.
 */
export class JiraObjectiveRefreshHandler implements WebhookEventHandler {
  readonly provider = 'jira';
  readonly event: string;
  readonly actions = null;
  private readonly webhooks: Pick<JiraSiteWebhookRepository, 'findByHook'>;
  private readonly reconcile: Pick<
    ObjectiveReconcile,
    'connectionIdsOfJiraSite'
  >;
  private readonly workflows: Pick<
    ObjectiveReconcileWorkflows,
    'requestRefresh'
  >;

  constructor(props: z.input<typeof jiraObjectiveRefreshHandlerPropsSchema>) {
    const parsed = jiraObjectiveRefreshHandlerPropsSchema.parse(props);
    this.event = parsed.event;
    this.webhooks = parsed.webhooks;
    this.reconcile = parsed.reconcile;
    this.workflows = parsed.workflows;
  }

  async handle(delivery: DispatchedDelivery): Promise<void> {
    const connectionIds = await DBOS.runStep(
      () => this.connectionIdsFor(delivery),
      { ...webhookStepRetries, name: 'jiraObjectiveRefreshConnections' },
    );
    for (const connectionId of connectionIds) {
      await this.workflows.requestRefresh({ connectionId });
    }
  }

  /** None when the webhook has been deleted since it received the delivery. */
  private async connectionIdsFor(
    delivery: DispatchedDelivery,
  ): Promise<string[]> {
    const [hookId = ''] = delivery.deliveryId.split(':');
    const webhook = await this.webhooks.findByHook({ hookId });
    if (webhook === null) {
      return [];
    }
    return this.reconcile.connectionIdsOfJiraSite({
      site: webhook.site,
      workspaceId: webhook.workspaceId,
    });
  }
}
