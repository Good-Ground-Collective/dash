import type { IncomingMessage, ServerResponse } from 'node:http';
import { text } from 'node:stream/consumers';

import { z } from 'zod';

const stopAckBodySchema = z.object({ stopIds: z.array(z.string()) });

/**
 * Mission Control's stop routes for the fake ingest: `GET` lists the `stops` not yet acknowledged,
 * as the real route does, and `POST` acknowledges ids, answering which were delivered now and
 * which were known already. `authenticate` is the ingest's bearer check, which writes the refusal
 * itself and returns false.
 */
export class FakeStopsRoute {
  readonly ackBatches: string[][] = [];
  readonly acked: string[] = [];
  stops: { id: string }[] = [];
  polls = 0;
  status: number | undefined;

  async handle(
    request: IncomingMessage,
    response: ServerResponse,
    authenticate: (failWith: number | undefined) => boolean,
  ): Promise<void> {
    if (request.method === 'POST') {
      const body = stopAckBodySchema.parse(JSON.parse(await text(request)));

      if (authenticate(this.status)) {
        this.acknowledge(response, body.stopIds);
      }
      return;
    }

    this.polls += 1;
    if (authenticate(this.status)) {
      const pending = this.stops.filter(({ id }) => !this.acked.includes(id));
      response
        .writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ stops: pending }));
    }
  }

  private acknowledge(response: ServerResponse, stopIds: string[]): void {
    this.ackBatches.push(stopIds);
    const delivered = stopIds.filter((id) => !this.acked.includes(id));
    const ignoredIds = stopIds.filter((id) => this.acked.includes(id));

    this.acked.push(...delivered);
    response
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ delivered, ignoredIds }));
  }
}
