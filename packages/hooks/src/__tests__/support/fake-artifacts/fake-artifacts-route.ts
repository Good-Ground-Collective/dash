import type { IncomingMessage, ServerResponse } from 'node:http';
import { buffer } from 'node:stream/consumers';

export interface ArtifactRefusal {
  issue: 'too-large' | 'hash-mismatch' | 'unsupported-media-type';
  message: string;
}

/**
 * Mission Control's artifact routes for the fake ingest: `HEAD` answers 200 for content held and 404
 * otherwise, and `PUT` stores the bytes (201 first time, 200 again) unless the hash has a refusal
 * queued, which answers 422. Every request is appended to the shared `events` list as
 * `head:<sha>` or `put:<sha>`. `authenticate` is the ingest's bearer check, which writes the
 * refusal itself and returns false.
 */
export class FakeArtifactsRoute {
  readonly held = new Map<string, { bytes: Buffer; mediaType: string }>();
  readonly refusals = new Map<string, ArtifactRefusal>();
  readonly heads: string[] = [];
  readonly puts: string[] = [];
  readonly keys: string[] = [];
  readonly events: string[];
  status: number | undefined;
  /** While set, `PUT` answers this status without storing anything. */
  putStatus: number | undefined;

  constructor(events: string[]) {
    this.events = events;
  }

  /** Marks content as already held by Mission Control. */
  hold(sha256: string): void {
    this.held.set(sha256, { bytes: Buffer.alloc(0), mediaType: 'text/html' });
  }

  async handle(
    request: IncomingMessage,
    response: ServerResponse,
    authenticate: (failWith: number | undefined) => boolean,
  ): Promise<void> {
    const sha256 = (request.url ?? '').split('/').at(-1) ?? '';
    const body = request.method === 'PUT' ? await buffer(request) : undefined;
    this.keys.push(String(request.headers.authorization));

    if (!authenticate(this.status)) {
      return;
    }
    if (request.method === 'HEAD') {
      this.heads.push(sha256);
      this.events.push(`head:${sha256}`);
      response.writeHead(this.held.has(sha256) ? 200 : 404).end();
      return;
    }

    this.puts.push(sha256);
    this.events.push(`put:${sha256}`);
    if (this.putStatus !== undefined) {
      response.writeHead(this.putStatus).end();
      return;
    }
    const refusal = this.refusals.get(sha256);
    if (refusal !== undefined) {
      response
        .writeHead(422, { 'content-type': 'application/json' })
        .end(JSON.stringify(refusal));
      return;
    }
    const seen = this.held.has(sha256);
    this.held.set(sha256, {
      bytes: body ?? Buffer.alloc(0),
      mediaType: String(request.headers['x-artifact-media-type']),
    });
    response
      .writeHead(seen ? 200 : 201, { 'content-type': 'application/json' })
      .end(JSON.stringify({ sha256, bytes: body?.length ?? 0 }));
  }
}
