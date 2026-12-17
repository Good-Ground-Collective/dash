import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { text } from 'node:stream/consumers';

import { z } from 'zod';

import { FakeArtifactsRoute } from '#src/__tests__/support/fake-artifacts/fake-artifacts-route.js';
import { FakeInboxRoute } from '#src/__tests__/support/fake-inbox/fake-inbox-route.js';
import { FakeMissionsRoute } from '#src/__tests__/support/fake-missions/fake-missions-route.js';
import { FakePresenceRoute } from '#src/__tests__/support/fake-presence/fake-presence-route.js';
import { FakeStopsRoute } from '#src/__tests__/support/fake-stops/fake-stops-route.js';
import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';

const batchSchema = z.object({
  heartbeats: z.array(
    z.looseObject({
      payload: z.looseObject({ sessionId: z.string(), seq: z.int() }),
    }),
  ),
});

const mailboxBodySchema = z.object({
  messages: z.array(z.looseObject({ id: z.string() })),
});

const addressSchema = z.looseObject({ port: z.int().positive() });

/** `up` answers normally; `refuse` answers `refusalStatus`; `store-then-hang` stores the batch and never answers, like a crash after the commit. */
export type FakeIngestMode = 'up' | 'refuse' | 'store-then-hang';

/**
 * Mission Control's batch ingest route on a local port: it checks the bearer key, answers one
 * result per heartbeat and stores each `(sessionId, seq)` once, as the real route does. It closes
 * each connection after answering, so no test depends on how long a pooled socket outlives a request.
 */
export class FakeIngest {
  readonly stored: { sessionId: string; seq: number }[] = [];
  readonly invalidSeqs = new Set<number>();
  readonly mailboxIds: string[] = [];
  readonly mailboxBatchSizes: number[] = [];
  readonly invalidMailboxIds = new Map<string, string>();
  readonly presenceRoute = new FakePresenceRoute();
  readonly missionsRoute = new FakeMissionsRoute();
  readonly stopsRoute = new FakeStopsRoute();
  readonly inboxRoute = new FakeInboxRoute();
  /** What Mission Control was asked, in order: `head:<sha>`, `put:<sha>` and `post:<envelope id>,...`. */
  readonly events: string[] = [];
  readonly artifactsRoute = new FakeArtifactsRoute(this.events);
  /** While set, the mailbox route answers 409 as it does for content or artifacts it lacks. */
  mailboxMissing: { hashes: string[]; artifactIds: string[] } | undefined;
  /** Clears `mailboxMissing` after it has answered once. */
  mailboxMissingOnce = false;
  /** When set, `mailboxMissing` answers only requests that carry this envelope id. */
  mailboxMissingFor: string | undefined;
  mailboxStatus: number | undefined;
  /** Mailbox requests with a body over this many bytes get a 413, as Mission Control's body limit does. */
  mailboxBodyLimit: number | undefined;
  oversizedMailboxRequests = 0;
  mode: FakeIngestMode = 'up';
  refusalStatus: 401 | 403 = 401;
  requests = 0;
  sent = 0;

  private server: Server;
  private hung: (() => void) | undefined;
  private readonly hangs: Promise<void>;
  private gate: Promise<void> | undefined;
  private openGate: (() => void) | undefined;
  private requestHeld: (() => void) | undefined;
  private heldRequest: Promise<void> | undefined;
  private port = 0;

  private constructor() {
    this.server = this.createServer();
    this.hangs = new Promise((resolve) => {
      this.hung = resolve;
    });
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  /** Makes every request wait, unanswered, until `releaseResponses`, for a slow Mission Control. */
  holdResponses(): void {
    this.heldRequest = new Promise((resolve) => {
      this.requestHeld = resolve;
    });
    this.gate = new Promise((resolve) => {
      this.openGate = resolve;
    });
  }

  /** Answers the requests held since `holdResponses`, and every later one at once. */
  releaseResponses(): void {
    this.openGate?.();
    this.gate = undefined;
  }

  /**
   * Resolves once a request is waiting on the latest `holdResponses` gate. Precondition:
   * `holdResponses` has been called on this instance, otherwise it rejects.
   */
  untilRequestHeld(): Promise<void> {
    if (this.heldRequest === undefined) {
      return Promise.reject(
        new Error('untilRequestHeld called without holdResponses'),
      );
    }
    return FakeIngest.untilArrived(
      this.heldRequest,
      'a request to be held by the fake ingest',
    );
  }

  /** Resolves when a `store-then-hang` request has stored its batch and is left hanging. */
  untilHung(): Promise<void> {
    return FakeIngest.untilArrived(
      this.hangs,
      'a request to be stored and left hanging by the fake ingest',
    );
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  /** Listens again on the same port after `stop`, as Mission Control coming back would. */
  async restart(): Promise<void> {
    this.server = this.createServer();
    await this.listen();
  }

  /** Changes the owner's flag, so the next presence request gets a new `ETag`. */
  setAway(away: boolean): void {
    this.presenceRoute.set(away);
  }

  seqs(): number[] {
    return this.stored.map(({ seq }) => seq);
  }

  private async listen(): Promise<void> {
    await new Promise<void>((resolve) =>
      this.server.listen(this.port, '127.0.0.1', () => resolve()),
    );
    this.port = addressSchema.parse(this.server.address()).port;
  }

  private createServer(): Server {
    return createServer((request, response) => {
      response.setHeader('connection', 'close');
      void this.handle(request, response);
    });
  }

  private async handle(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const base = `/api/agents/${FakeIngest.REPORTER}`;
    const route = this.routeByUrl(request.url, base);
    if (route !== undefined) {
      await route.handle(request, response, (failWith) =>
        this.authenticate(request, response, failWith),
      );
      return;
    }
    this.requests += 1;
    if (this.gate !== undefined) {
      this.requestHeld?.();
      await this.gate;
    }
    const raw = JSON.parse(await text(request));
    if (request.url === `/api/agents/${FakeIngest.REPORTER}/mailbox`) {
      this.handleMailbox(request, response, mailboxBodySchema.parse(raw));
      return;
    }
    const body = batchSchema.parse(raw);
    const expectedPath = `/api/agents/${FakeIngest.REPORTER}/heartbeats/batch`;
    const authorized =
      request.headers.authorization === `Bearer ${FakeIngest.API_KEY}`;

    if (request.url !== expectedPath) {
      response.writeHead(404).end();
      return;
    }
    if (this.mode === 'refuse') {
      response.writeHead(this.refusalStatus).end();
      return;
    }
    if (!authorized) {
      response.writeHead(401).end();
      return;
    }

    this.sent += body.heartbeats.length;
    const results = body.heartbeats.map(({ payload }) => this.store(payload));
    if (this.mode === 'store-then-hang') {
      this.hung?.();
      return;
    }
    response
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ results }));
  }

  private routeByUrl(url: string | undefined, base: string) {
    const stops = [`${base}/mailbox/stops`, `${base}/mailbox/stops/ack`];
    if (url === `${base}/presence`) {
      return this.presenceRoute;
    }
    if (url === `${base}/inbox` || url === `${base}/inbox/ack`) {
      return this.inboxRoute;
    }
    if (url === `${base}/missions`) {
      return this.missionsRoute;
    }
    if (url?.startsWith(`${base}/artifacts/`) === true) {
      return this.artifactsRoute;
    }
    return stops.includes(url ?? '') ? this.stopsRoute : undefined;
  }

  private authenticate(
    request: IncomingMessage,
    response: ServerResponse,
    failWith?: number,
  ) {
    if (this.mode === 'refuse') {
      response.writeHead(this.refusalStatus).end();
      return false;
    }
    if (request.headers.authorization !== `Bearer ${FakeIngest.API_KEY}`) {
      response.writeHead(401).end();
      return false;
    }
    if (failWith !== undefined) {
      response.writeHead(failWith).end();
      return false;
    }
    return true;
  }

  private handleMailbox(
    request: IncomingMessage,
    response: ServerResponse,
    body: z.output<typeof mailboxBodySchema>,
  ): void {
    if (!this.authenticate(request, response)) {
      return;
    }
    if (this.mailboxStatus !== undefined) {
      response.writeHead(this.mailboxStatus).end();
      return;
    }

    const bytes = Number(request.headers['content-length']);
    if (this.mailboxBodyLimit !== undefined && bytes > this.mailboxBodyLimit) {
      this.oversizedMailboxRequests += 1;
      response.writeHead(413).end();
      return;
    }

    const { messages } = body;
    this.events.push(`post:${messages.map(({ id }) => id).join(',')}`);
    const missingApplies =
      this.mailboxMissingFor === undefined ||
      messages.some(({ id }) => id === this.mailboxMissingFor);
    if (this.mailboxMissing !== undefined && missingApplies) {
      const missing = this.mailboxMissing;
      if (this.mailboxMissingOnce) {
        this.mailboxMissing = undefined;
      }
      response.writeHead(409, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          statusCode: 409,
          code: 'ARTIFACT_CONTENT_MISSING',
          error: 'Conflict',
          message: 'content missing',
          ...missing,
        }),
      );
      return;
    }
    this.mailboxBatchSizes.push(messages.length);
    const results = messages.map(({ id }) => {
      const reason = this.invalidMailboxIds.get(id);
      if (reason !== undefined) {
        return {
          outcome: 'invalid',
          reason,
          issues: [{ path: 'payload', message: 'rejected by the test' }],
        };
      }
      const seen = this.mailboxIds.includes(id);
      this.mailboxIds.push(id);
      return {
        outcome: seen ? 'duplicate' : 'created',
        questionId: '00000000-0000-4000-8000-000000000000',
      };
    });
    response
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ results }));
  }

  private store(payload: { sessionId: string; seq: number }) {
    if (this.invalidSeqs.has(payload.seq)) {
      return {
        outcome: 'invalid',
        issues: [{ path: 'payload.seq', message: 'rejected by the test' }],
      };
    }
    const seen = this.stored.some(
      (row) => row.sessionId === payload.sessionId && row.seq === payload.seq,
    );
    if (seen) {
      return { outcome: 'duplicate', heartbeat: {} };
    }

    this.stored.push({ sessionId: payload.sessionId, seq: payload.seq });
    return { outcome: 'created', heartbeat: {} };
  }

  static readonly API_KEY = 'dash_dev_relay-test-key-0123456789';
  static readonly REPORTER = 'test-laptop';

  static async start(): Promise<FakeIngest> {
    const ingest = new FakeIngest();
    await ingest.listen();
    return ingest;
  }

  private static async untilArrived(
    event: Promise<void>,
    awaited: string,
  ): Promise<void> {
    let arrived = false;
    void event.then(() => {
      arrived = true;
    });

    await RealWait.until(() => arrived, awaited);
  }
}
