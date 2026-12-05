import type { IncomingMessage, ServerResponse } from 'node:http';
import { text } from 'node:stream/consumers';

import { z } from 'zod';

import type { PresenceState } from '#src/services/mission-control-mailbox/presence-reading.js';

const presenceBodySchema = z.object({ away: z.boolean() });

/**
 * Mission Control's presence route for the fake ingest: `GET` answers the owner's flag with an
 * `ETag` and a 304 for an `If-None-Match` that is current; `PUT` sets it. `authenticate` is the
 * ingest's bearer check, which writes the refusal itself and returns false.
 */
export class FakePresenceRoute {
  readonly requests: (string | undefined)[] = [];
  readonly puts: string[] = [];
  status: number | undefined;
  reading: PresenceState = { away: false, updatedAt: null };

  private version = 1;

  /** Changes the owner's flag, so the next request gets a new `ETag`. */
  set(away: boolean): void {
    this.reading = { away, updatedAt: '2026-12-04T10:00:00.000Z' };
    this.version += 1;
  }

  async handle(
    request: IncomingMessage,
    response: ServerResponse,
    authenticate: (failWith: number | undefined) => boolean,
  ): Promise<void> {
    if (request.method === 'PUT') {
      const raw = await text(request);

      this.puts.push(raw);
      if (authenticate(this.status)) {
        this.set(presenceBodySchema.parse(JSON.parse(raw)).away);
        response
          .writeHead(200, { 'content-type': 'application/json' })
          .end(JSON.stringify(this.reading));
      }
      return;
    }

    this.requests.push(request.headers['if-none-match']);
    if (!authenticate(this.status)) {
      return;
    }
    const etag = `"presence-${this.version}"`;
    if (request.headers['if-none-match'] === etag) {
      response.writeHead(304, { etag }).end();
      return;
    }
    response
      .writeHead(200, { 'content-type': 'application/json', etag })
      .end(JSON.stringify(this.reading));
  }
}
