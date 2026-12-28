import type { WebhookPayload } from '@dash/integrations-core';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import { webhookDeliveryTable } from '#src/connections/repositories/webhook-deliveries/webhook-deliveries-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleWebhookPayloadRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface WebhookPayloadRepository {
  /** The body a stored delivery carried, or null when the delivery is gone, as after its seven days, or had no JSON object body. */
  payload(props: {
    provider: string;
    deliveryId: string;
  }): Promise<WebhookPayload | null>;
}

export class DrizzleWebhookPayloadRepository implements WebhookPayloadRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleWebhookPayloadRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleWebhookPayloadRepositoryPropsSchema.parse(props).database;
  }

  async payload(props: {
    provider: string;
    deliveryId: string;
  }): Promise<WebhookPayload | null> {
    const [row] = await this.database.system
      .select({ payload: webhookDeliveryTable.payload })
      .from(webhookDeliveryTable)
      .where(
        and(
          eq(webhookDeliveryTable.provider, props.provider),
          eq(webhookDeliveryTable.deliveryId, props.deliveryId),
        ),
      );
    return row?.payload ?? null;
  }
}
