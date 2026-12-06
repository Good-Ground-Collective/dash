import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

/** A request the fake server saw. */
export interface SeenRequest {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
}

/** What the fake server answers a request with. */
export interface FakeAnswer {
  status: number;
  body?: unknown;
}

/** A local HTTP server that answers as `answerWith` says and remembers every request, standing in for Mission Control or any host a page might call. */
export class FakeHttpServer {
  readonly seen: SeenRequest[] = [];
  private readonly server: Server;
  private readonly script = {
    answer: (_request: SeenRequest): FakeAnswer => ({ status: 404 }),
  };

  private constructor() {
    this.server = createServer((request, response) => {
      this.respond(request, response);
    });
  }

  get url(): string {
    // SAFETY: the server listens on a TCP port, so `address()` is an AddressInfo.
    const { port } = this.server.address() as AddressInfo;
    return `http://127.0.0.1:${port}`;
  }

  answerWith(answer: (request: SeenRequest) => FakeAnswer): void {
    this.script.answer = answer;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.server.close(() => resolve());
      this.server.closeAllConnections();
    });
  }

  private respond(request: IncomingMessage, response: ServerResponse): void {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const seen: SeenRequest = {
        method: request.method ?? 'GET',
        url: request.url ?? '/',
        headers: request.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      };
      this.seen.push(seen);
      const answer = this.script.answer(seen);
      const body = JSON.stringify(answer.body ?? {});
      response.writeHead(answer.status, {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(body),
      });
      response.end(body);
    });
  }

  static async start(): Promise<FakeHttpServer> {
    const fake = new FakeHttpServer();
    await new Promise<void>((resolve) => {
      fake.server.listen(0, '127.0.0.1', resolve);
    });
    return fake;
  }
}
