import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';

const choiceSchema = z.object({ away: z.boolean() });

interface StubJson {
  status: number;
  body: object;
}

/** The shared event stream the stub publishes on. */
interface PresenceEvents {
  publish(frame: { type: string; data: object }): void;
  drop(): void;
}

/**
 * Mission Control's `GET` and `PUT /api/people/me/presence` for `MissionControlStub`, for the
 * e2e tests' one person, in memory, publishing `presence.updated` on every change. They start
 * out not away. `POST /api/people/me/presence/__stub/remote?away=` switches it as another
 * device would, publishing the event, `.../__stub/silent?away=` switches it without one,
 * `.../__stub/refuse?on=` makes the next switches answer 503 while on, and `.../__stub/drop`
 * ends every open event stream.
 */
export class PresenceStub {
  private away = false;
  private updatedAt: string | null = null;
  private refusing = false;
  private readonly events: PresenceEvents;

  constructor(props: { events: PresenceEvents }) {
    this.events = props.events;
  }

  reset(): void {
    this.away = false;
    this.updatedAt = null;
    this.refusing = false;
  }

  async serve(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const chunk of props.request) {
      chunks.push(Buffer.from(chunk));
    }
    const reply = this.route({
      method: props.request.method ?? 'GET',
      url: props.url,
      body: Buffer.concat(chunks).toString('utf8'),
      signedIn: props.signedIn,
    });
    props.response.writeHead(reply.status, {
      'content-type': 'application/json',
    });
    props.response.end(JSON.stringify(reply.body));
  }

  private route(props: {
    method: string;
    url: URL;
    body: string;
    signedIn: boolean;
  }): StubJson {
    const { pathname, searchParams } = props.url;
    if (pathname.endsWith('/__stub/remote')) {
      this.store(searchParams.get('away') === 'true');
      this.events.publish({ type: 'presence.updated', data: this.presence() });
      return { status: 200, body: this.presence() };
    }
    if (pathname.endsWith('/__stub/silent')) {
      this.store(searchParams.get('away') === 'true');
      return { status: 200, body: this.presence() };
    }
    if (pathname.endsWith('/__stub/refuse')) {
      this.refusing = searchParams.get('on') === 'true';
      return { status: 200, body: {} };
    }
    if (pathname.endsWith('/__stub/drop')) {
      this.events.drop();
      return { status: 200, body: {} };
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (props.method === 'PUT') {
      if (this.refusing) {
        return { status: 503, body: { code: 'UNAVAILABLE' } };
      }
      const choice = choiceSchema.safeParse(JSON.parse(props.body || '{}'));
      if (!choice.success) {
        return { status: 400, body: { code: 'FST_ERR_VALIDATION' } };
      }
      this.store(choice.data.away);
      this.events.publish({ type: 'presence.updated', data: this.presence() });
    }
    return { status: 200, body: this.presence() };
  }

  private store(away: boolean): void {
    this.away = away;
    this.updatedAt = new Date().toISOString();
  }

  private presence() {
    return { away: this.away, updatedAt: this.updatedAt };
  }

  static serves(pathname: string): boolean {
    return pathname.startsWith('/api/people/me/presence');
  }
}
