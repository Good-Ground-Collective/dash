import { connect } from 'node:net';
import { text } from 'node:stream/consumers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { CapturedLog } from '#src/platform/exposures/http/__tests__/support/captured-log.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';

const secret = 'one-time-code-value';

const addressSchema = z.object({ port: z.number() });

const requestLine = `GET /unserved?code=${secret} HTTP/1.1\r\nHost: dash.test\r\n`;

const listeningServerPropsSchema = z.object({
  app: z.custom<ZodFastifyInstance>(),
});

/** A listening server logging at `trace`, and what it logged. */
class ListeningServer {
  readonly log = new CapturedLog();

  readonly app: ZodFastifyInstance;

  constructor(props: z.input<typeof listeningServerPropsSchema>) {
    const { app } = listeningServerPropsSchema.parse(props);
    this.app = app;
    this.log.attach(app);
  }

  /** Sends `request` over a real connection and reads what comes back until it closes. */
  async answerTo(request: string): Promise<string> {
    const socket = connect(
      addressSchema.parse(this.app.server.address()).port,
      '127.0.0.1',
    );
    socket.write(request);
    return text(socket);
  }

  expectOnlyTheCode(code: string): void {
    const logged = this.log.text();
    expect(logged).toContain(`"code":"${code}"`);
    expect(logged).not.toContain(secret);
    expect(logged).not.toContain([...Buffer.from(secret)].join(','));
    expect(logged).not.toContain('rawPacket');
  }

  static async start(): Promise<ListeningServer> {
    const app = await new HttpServer({
      config: { corsOrigins: [], environment: 'test', logLevel: 'trace' },
      modules: [],
    }).build();
    const server = new ListeningServer({ app });
    await app.listen({ host: '127.0.0.1', port: 0 });
    return server;
  }
}

let server: ListeningServer;

beforeEach(async () => {
  server = await ListeningServer.start();
});

afterEach(async () => {
  await server.app.close();
});

describe('CodeLoggingClientErrorResponder', () => {
  it.each([
    [
      'oversized headers',
      `${requestLine}X-Long: ${'x'.repeat(17 * 1024)}\r\n\r\n`,
      'HTTP/1.1 431 Request Header Fields Too Large',
      'HPE_HEADER_OVERFLOW',
    ],
    [
      'a malformed header',
      `${requestLine}Bad Header: x\r\n\r\n`,
      'HTTP/1.1 400 Bad Request',
      'HPE_INVALID_HEADER_TOKEN',
    ],
  ])(
    'answers %s and logs only the error’s code',
    async (_name, request, statusLine, code) => {
      const answer = await server.answerTo(request);

      expect(answer.split('\r\n', 1)[0]).toBe(statusLine);
      server.expectOnlyTheCode(code);
    },
  );

  it('answers 408 for a request that takes too long', async () => {
    server.app.server.once('connection', (socket) => {
      server.app.server.emit(
        'clientError',
        Object.assign(new Error('timeout'), {
          code: 'ERR_HTTP_REQUEST_TIMEOUT',
        }),
        socket,
      );
    });

    const answer = await server.answerTo('');

    expect(answer).toContain('HTTP/1.1 408 Request Timeout');
    expect(answer).toContain(
      '{"error":"Request Timeout","message":"Client Timeout","statusCode":408}',
    );
  });
});
