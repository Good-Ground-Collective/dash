import type { IncomingMessage, ServerResponse } from 'node:http';
import { text } from 'node:stream/consumers';

import { missionStatus } from '@good-ground-collective/agentic-communication-standards';
import type { z } from 'zod';

import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';

/**
 * Mission Control's mission report route for the fake ingest: it parses each body with the
 * standards `mission.status` schema, keeps it, and answers 200 unless a test sets `status`.
 * `authenticate` is the ingest's bearer check, which writes the refusal itself and returns false.
 */
export class FakeMissionsRoute {
  readonly reports: z.output<typeof missionStatus.schema>[] = [];
  status: number | undefined;
  requests = 0;
  /** When true a request is taken but never answered, as a hung Mission Control does. */
  hangs = false;
  abandonedRequests = 0;

  async handle(
    request: IncomingMessage,
    response: ServerResponse,
    authenticate: (failWith: number | undefined) => boolean,
  ): Promise<void> {
    const raw = await text(request);

    this.requests += 1;
    if (this.hangs) {
      response.on('close', () => {
        this.abandonedRequests += 1;
      });
      return;
    }
    if (!authenticate(this.status)) {
      return;
    }
    this.reports.push(missionStatus.schema.parse(JSON.parse(raw)));
    response
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ outcome: 'stored' }));
  }

  /** Resolves once `count` requests have arrived, answered or not. */
  untilRequests(count: number): Promise<void> {
    return RealWait.until(
      () => this.requests >= count,
      `${count} mission report request(s); ${this.requests} arrived`,
    );
  }
}
