import { z } from 'zod';

import type {
  MailboxResponse,
  QuestionsHarness,
} from '#src/questions/__tests__/support/questions-harness.ts';
import {
  type AgentInboxItem,
  agentInboxSchema,
} from '#src/questions/contracts/agent-inbox.ts';

const responseBodySchema = z.record(z.string(), z.json());

const inboxPropsSchema = z.object({
  served: z.custom<QuestionsHarness>(),
});

/** The forwarder's side of the inbox feed over a harness: fetch and acknowledge. */
export class InboxRequests {
  private readonly served: QuestionsHarness;

  constructor(props: z.input<typeof inboxPropsSchema>) {
    this.served = inboxPropsSchema.parse(props).served;
  }

  /** `GET /api/agents/:reporterName/inbox`, without a key when `authorization` is omitted. */
  async fetch(props: {
    reporterName?: string;
    authorization?: string;
  }): Promise<MailboxResponse> {
    return this.send({
      method: 'GET',
      url: `/api/agents/${props.reporterName ?? 'seth-laptop'}/inbox`,
      authorization: props.authorization,
    });
  }

  /** The items a fetch with the bench key answers, parsed with the contract. */
  async items(
    authorization = this.served.benchKey(),
  ): Promise<AgentInboxItem[]> {
    const response = await this.fetch({ authorization });
    return agentInboxSchema.parse(response.body).items;
  }

  /** `POST /api/agents/:reporterName/inbox/ack` with `body`. */
  async acknowledge(props: {
    reporterName?: string;
    authorization?: string;
    body: unknown;
  }): Promise<MailboxResponse> {
    return this.send({
      method: 'POST',
      url: `/api/agents/${props.reporterName ?? 'seth-laptop'}/inbox/ack`,
      authorization: props.authorization,
      payload: JSON.stringify(props.body),
    });
  }

  /** Acknowledges `ids` with the bench key. */
  async acknowledgeAsBench(ids: string[]): Promise<MailboxResponse> {
    return this.acknowledge({
      authorization: this.served.benchKey(),
      body: { ids },
    });
  }

  private async send(props: {
    method: 'GET' | 'POST';
    url: string;
    authorization: string | undefined;
    payload?: string;
  }): Promise<MailboxResponse> {
    const response = await this.served.app.inject({
      method: props.method,
      url: props.url,
      headers: {
        'content-type': 'application/json',
        authorization: props.authorization ?? '',
      },
      payload: props.payload ?? '',
    });
    return {
      statusCode: response.statusCode,
      body: responseBodySchema.parse(response.json()),
    };
  }
}
