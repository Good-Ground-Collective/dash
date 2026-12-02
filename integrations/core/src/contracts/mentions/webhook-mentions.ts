import type { WebhookPayload } from '#src/contracts/connect-flow-records.ts';
import type { Mention } from '#src/contracts/mentions/mention-records.ts';

/**
 * Reads the text a provider's webhook delivery carries that names anyone, whoever they are:
 * the delivery does not say whom Dash cares about. A delivery that carries no such text, or
 * whose payload is not the shape the provider documents, yields none.
 */
export interface WebhookMentionReader {
  read(props: {
    event: string;
    action: string | null;
    payload: WebhookPayload;
  }): Mention[];
}
