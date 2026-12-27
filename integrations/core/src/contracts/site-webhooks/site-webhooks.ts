import type {
  WebhookDelivery,
  WebhookHeaders,
} from '#src/contracts/connect-flow-records.ts';

/**
 * Checks the deliveries a provider sends for a webhook registered on one of its sites, each
 * signed with that webhook's own secret. Null when the delivery is not one the secret signed.
 */
export interface SiteWebhooks {
  verify(props: {
    secret: string;
    headers: WebhookHeaders;
    body: Uint8Array;
  }): Promise<WebhookDelivery | null>;
}
