import { createServer, type Server } from 'node:http';

import { z } from 'zod';

const addressSchema = z.looseObject({ port: z.int().positive() });

/** What a fake collector was sent. */
export interface CollectedRequest {
  path: string;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

/** An OTLP collector on a local port that records every request and answers with a status the test sets. */
export class FakeCollector {
  readonly requests: CollectedRequest[] = [];
  status = 200;
  port = 0;
  private readonly server: Server;

  private constructor(server: Server) {
    this.server = server;
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => {
      this.server.close(() => {
        resolve();
      });
    });
  }

  static async start(port = 0): Promise<FakeCollector> {
    const collector: FakeCollector = new FakeCollector(
      createServer((request, response) => {
        const chunks: Buffer[] = [];
        request.on('data', (chunk: Buffer) => chunks.push(chunk));
        request.on('end', () => {
          collector.requests.push({
            path: request.url ?? '',
            headers: request.headers,
            body: Buffer.concat(chunks),
          });
          response.writeHead(collector.status).end();
        });
      }),
    );
    await new Promise<void>((resolve) => {
      collector.server.listen(port, '127.0.0.1', resolve);
    });
    collector.port = addressSchema.parse(collector.server.address()).port;
    return collector;
  }
}
