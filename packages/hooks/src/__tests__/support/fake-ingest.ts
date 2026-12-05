import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { text } from 'node:stream/consumers';

import { z } from 'zod';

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

interface FakePresence {
  away: boolean;
  updatedAt: string | null;
}

const namedAnswerSchema = z.looseObject({
  payload: z.looseObject({ questionId: z.string() }),
});

const ackBodySchema = z.object({ questionIds: z.array(z.string()) });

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
  readonly acked: string[] = [];
  readonly ackBatches: string[][] = [];
  readonly presenceRequests: (string | undefined)[] = [];
  mailboxStatus: number | undefined;
  answersStatus: number | undefined;
  presenceStatus: number | undefined;
  answers: object[] = [];
  answerPolls = 0;
  presence: FakePresence = { away: false, updatedAt: null };
  mode: FakeIngestMode = 'up';
  refusalStatus: 401 | 403 = 401;
  requests = 0;
  sent = 0;

  private presenceVersion = 1;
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
    return this.heldRequest;
  }

  /** Resolves when a `store-then-hang` request has stored its batch and is left hanging. */
  untilHung(): Promise<void> {
    return this.hangs;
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
    this.presence = { away, updatedAt: '2026-12-04T10:00:00.000Z' };
    this.presenceVersion += 1;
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
    if (request.url === `${base}/presence`) {
      this.handlePresence(request, response);
      return;
    }
    if (request.url === `${base}/mailbox/answers`) {
      this.handleAnswers(request, response);
      return;
    }
    this.requests += 1;
    if (this.gate !== undefined) {
      this.requestHeld?.();
      await this.gate;
    }
    const raw = JSON.parse(await text(request));
    if (request.url === `${base}/mailbox/answers/ack`) {
      this.handleAck(request, response, ackBodySchema.parse(raw));
      return;
    }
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

  private authorize(request: IncomingMessage, response: ServerResponse) {
    return this.authenticate(request, response, this.answersStatus);
  }

  private handlePresence(
    request: IncomingMessage,
    response: ServerResponse,
  ): void {
    this.presenceRequests.push(request.headers['if-none-match']);
    if (!this.authenticate(request, response, this.presenceStatus)) {
      return;
    }
    const etag = `"presence-${this.presenceVersion}"`;
    if (request.headers['if-none-match'] === etag) {
      response.writeHead(304, { etag }).end();
      return;
    }
    response
      .writeHead(200, { 'content-type': 'application/json', etag })
      .end(JSON.stringify(this.presence));
  }

  private handleAnswers(
    request: IncomingMessage,
    response: ServerResponse,
  ): void {
    this.answerPolls += 1;
    if (!this.authorize(request, response)) {
      return;
    }
    const pending = this.answers.filter((answer) => {
      const named = namedAnswerSchema.safeParse(answer);
      return !(
        named.success && this.acked.includes(named.data.payload.questionId)
      );
    });
    response
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ answers: pending }));
  }

  private handleAck(
    request: IncomingMessage,
    response: ServerResponse,
    body: z.output<typeof ackBodySchema>,
  ): void {
    if (!this.authorize(request, response)) {
      return;
    }
    this.ackBatches.push(body.questionIds);
    const delivered = body.questionIds.filter((id) => !this.acked.includes(id));
    const ignoredIds = body.questionIds.filter((id) => this.acked.includes(id));
    this.acked.push(...delivered);
    response
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ delivered, ignoredIds }));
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

    const { messages } = body;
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
}
