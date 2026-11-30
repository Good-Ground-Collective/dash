import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import {
  type DispatchedDelivery,
  type WebhookEventHandler,
  webhookStepRetries,
} from '#src/connections/contracts/webhook-events.ts';
import type { ObjectiveReconcile } from '#src/objectives/services/objective-reconcile/objective-reconcile.ts';
import type { ObjectiveReconcileWorkflows } from '#src/objectives/services/objective-reconcile-workflows/objective-reconcile-workflows.ts';

const objectiveRefreshHandlerPropsSchema = z.object({
  provider: z.string().min(1),
  event: z.string().min(1),
  actions: z.array(z.string().min(1)).readonly().nullable(),
  reconcile: z.custom<Pick<ObjectiveReconcile, 'connectionIdOf'>>(),
  workflows: z.custom<Pick<ObjectiveReconcileWorkflows, 'requestRefresh'>>(),
});

/** Asks for a fresh read of a connection's objectives when its provider reports a change to a ticket, unless Dash reads no objectives from that connection. */
export class ObjectiveRefreshHandler implements WebhookEventHandler {
  readonly provider: string;
  readonly event: string;
  readonly actions: readonly string[] | null;
  private readonly reconcile: Pick<ObjectiveReconcile, 'connectionIdOf'>;
  private readonly workflows: Pick<
    ObjectiveReconcileWorkflows,
    'requestRefresh'
  >;

  constructor(props: z.input<typeof objectiveRefreshHandlerPropsSchema>) {
    const parsed = objectiveRefreshHandlerPropsSchema.parse(props);
    this.provider = parsed.provider;
    this.event = parsed.event;
    this.actions = parsed.actions;
    this.reconcile = parsed.reconcile;
    this.workflows = parsed.workflows;
  }

  async handle(delivery: DispatchedDelivery): Promise<void> {
    const { installationId } = delivery;
    if (installationId === null) {
      return;
    }

    const connectionId = await DBOS.runStep(
      () =>
        this.reconcile.connectionIdOf({
          provider: this.provider,
          installationId,
        }),
      { ...webhookStepRetries, name: 'objectiveRefreshConnection' },
    );
    if (connectionId !== null) {
      await this.workflows.requestRefresh({ connectionId });
    }
  }
}
