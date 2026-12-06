import { createHash } from 'node:crypto';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

/** One request the server received, as the signature checks need it. */
export interface FakeS3Request {
  method: string;
  path: string;
  authorization: string | undefined;
  contentSha256: string | undefined;
  amzDate: string | undefined;
  body: Buffer;
}

interface FakeS3Object {
  bytes: Buffer;
  contentType: string;
}

/**
 * A local stand-in for an S3 bucket. It stores objects by path, answers PUT, GET, HEAD and DELETE
 * like S3 does, and refuses a request whose `x-amz-content-sha256` does not match its body or whose
 * `Authorization` is not a SigV4 header, so a client that signs wrongly fails here.
 */
export class FakeS3Server {
  readonly requests: FakeS3Request[] = [];
  readonly url: string;
  private readonly objects = new Map<string, FakeS3Object>();
  private nextFailure: number | null = null;
  private readonly server: Server;

  private constructor(props: { port: number; server: Server }) {
    this.server = props.server;
    this.url = `http://127.0.0.1:${props.port}`;
  }

  /** Paths of the objects the server holds. */
  get paths(): string[] {
    return [...this.objects.keys()];
  }

  /** Makes the next request of any kind answer with `status`. */
  failNextWith(status: number): void {
    this.nextFailure = status;
  }

  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => {
      this.server.close(() => {
        resolve();
      });
    });
  }

  private answer(props: {
    request: IncomingMessage;
    response: ServerResponse;
    body: Buffer;
  }): void {
    const { request, response, body } = props;
    const received: FakeS3Request = {
      method: request.method ?? '',
      path: request.url ?? '',
      authorization: request.headers.authorization,
      contentSha256: FakeS3Server.header(
        request.headers['x-amz-content-sha256'],
      ),
      amzDate: FakeS3Server.header(request.headers['x-amz-date']),
      body,
    };
    this.requests.push(received);

    if (this.nextFailure !== null) {
      response.writeHead(this.nextFailure).end();
      this.nextFailure = null;
    } else if (!received.authorization?.startsWith('AWS4-HMAC-SHA256 ')) {
      response.writeHead(403).end();
    } else if (
      received.method === 'PUT' &&
      received.contentSha256 !== createHash('sha256').update(body).digest('hex')
    ) {
      response.writeHead(400).end();
    } else {
      this.respond({
        received,
        contentType: FakeS3Server.header(request.headers['content-type']),
        response,
      });
    }
  }

  private respond(props: {
    received: FakeS3Request;
    contentType: string | undefined;
    response: ServerResponse;
  }): void {
    const { received, response } = props;
    if (received.method === 'PUT') {
      this.objects.set(received.path, {
        bytes: received.body,
        contentType: props.contentType ?? '',
      });
      response.writeHead(200).end();
      return;
    }
    if (received.method === 'DELETE') {
      this.objects.delete(received.path);
      response.writeHead(204).end();
      return;
    }
    const stored = this.objects.get(received.path);
    if (stored === undefined) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      'content-type': stored.contentType,
      'content-length': stored.bytes.byteLength,
    });
    response.end(received.method === 'HEAD' ? undefined : stored.bytes);
  }

  static async start(): Promise<FakeS3Server> {
    let fake: FakeS3Server | undefined;
    const server = createServer((request, response) => {
      void FakeS3Server.read(request).then((body) => {
        fake?.answer({ request, response, body });
      });
    });
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    // SAFETY: a server listening on a TCP port reports an address with a port, not a pipe path.
    const { port } = server.address() as AddressInfo;
    fake = new FakeS3Server({ port, server });
    return fake;
  }

  private static async read(request: IncomingMessage): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      // SAFETY: a request without `setEncoding` yields Buffer chunks.
      chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks);
  }

  private static header(
    value: string | string[] | undefined,
  ): string | undefined {
    return Array.isArray(value) ? value[0] : value;
  }
}
