import type { IncomingMessage, ServerResponse } from 'node:http';
import { text } from 'node:stream/consumers';

import { z } from 'zod';

const inboxEnvelopeSchema = z.looseObject({
  kind: z.string().optional(),
  id: z.string().optional(),
  payload: z.looseObject({
    questionId: z.string().optional(),
    sessionId: z.string().optional(),
  }),
});

const ackBodySchema = z.object({ ids: z.array(z.string()) });

/** One item of the feed as Mission Control hands it over. */
export interface InboxFeedItem {
  sessionId: string | undefined;
  fileName: string;
  envelope: unknown;
}

/**
 * Mission Control's inbox feed for the fake ingest: `GET` lists the items not yet acknowledged, the
 * `answers` as `<questionId>.answer.json` items for their own session and then `items` as given, and
 * `POST` acknowledges ids, answering which were delivered now and which were known already. An answer
 * is acknowledged by its question id and any other item by its envelope id. `authenticate` is the
 * ingest's bearer check, which writes the refusal itself and returns false.
 */
export class FakeInboxRoute {
  readonly ackBatches: string[][] = [];
  readonly acked: string[] = [];
  answers: object[] = [];
  items: InboxFeedItem[] = [];
  polls = 0;
  status: number | undefined;

  async handle(
    request: IncomingMessage,
    response: ServerResponse,
    authenticate: (failWith: number | undefined) => boolean,
  ): Promise<void> {
    if (request.method === 'POST') {
      const body = ackBodySchema.parse(JSON.parse(await text(request)));

      if (authenticate(this.status)) {
        this.acknowledge(response, body.ids);
      }
      return;
    }

    this.polls += 1;
    if (authenticate(this.status)) {
      const pending = this.feed().filter(
        (item) => !this.acked.includes(FakeInboxRoute.ackId(item) ?? ''),
      );
      response
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ items: pending }));
    }
  }

  private feed(): InboxFeedItem[] {
    return [
      ...this.answers.map((envelope) => {
        const { payload } = inboxEnvelopeSchema
          .catch({ payload: {} })
          .parse(envelope);
        return {
          sessionId: payload.sessionId,
          fileName: `${payload.questionId}.answer.json`,
          envelope,
        };
      }),
      ...this.items,
    ];
  }

  private acknowledge(response: ServerResponse, ids: string[]): void {
    this.ackBatches.push(ids);
    const delivered = ids.filter((id) => !this.acked.includes(id));
    const ignoredIds = ids.filter((id) => this.acked.includes(id));

    this.acked.push(...delivered);
    response
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ delivered, ignoredIds }));
  }

  private static ackId(item: InboxFeedItem): string | undefined {
    const parsed = inboxEnvelopeSchema.safeParse(item.envelope);
    if (!parsed.success) {
      return undefined;
    }

    const { kind, id, payload } = parsed.data;
    return kind === undefined || kind === 'agent.answer'
      ? payload.questionId
      : id;
  }
}
