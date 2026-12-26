import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';

export const credentialBodySchema = z.object({
  response: z.object({ id: z.string() }),
  name: z.string().optional(),
});

export interface StubPerson {
  id: string;
  name: string;
  email: string;
}

/** The person `MissionControlStub` signs in without a passkey. Their id is fixed, so the stubs can say what they answered. */
export const stubViewer: StubPerson = {
  id: '10000000-0000-4000-8000-0000000000a0',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
};

/** What `MissionControlStub` answers a `/api/auth` request with. */
export interface StubReply {
  status: number;
  body: object | null;
  cookie?: string;
  headers?: Record<string, string>;
}

/** Reads what the stubs need from a raw Node request. */
export class StubRequest {
  static async body(request: IncomingMessage): Promise<string> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  /** Writes `answer` as JSON, or as an empty response when it has no body. */
  static respond(props: {
    response: ServerResponse;
    answer: { status: number; body: object | null };
  }): void {
    const { response, answer } = props;
    if (answer.body === null) {
      response.writeHead(answer.status).end();
      return;
    }
    response.writeHead(answer.status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(answer.body));
  }

  /** Lets the web app at `webOrigin` call the stub with credentials and read `Retry-After`. */
  static allowCors(props: {
    response: ServerResponse;
    webOrigin: string;
  }): void {
    const { response } = props;
    response.setHeader('access-control-allow-origin', props.webOrigin);
    response.setHeader('access-control-allow-credentials', 'true');
    response.setHeader('access-control-allow-headers', 'accept, content-type');
    response.setHeader(
      'access-control-allow-methods',
      'GET, POST, PUT, PATCH, DELETE',
    );
    response.setHeader('access-control-expose-headers', 'retry-after');
  }
}
