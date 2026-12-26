import { PassThrough } from 'node:stream';

import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { LiveEventsSignInRequiredError } from '#src/live/errors.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import { CapturedWorkspaceAudience } from '#src/live/services/workspace-audience/workspace-audience.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const eventsRoutesPropsSchema = z.object({
  liveEvents: z.custom<LiveEvents>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  sessionCheckMilliseconds: z.int().positive().default(60_000),
});

const keepAliveMilliseconds = 15_000;
const maxBufferedBytes = 1024 * 1024;

/**
 * `GET /events`: a Server-Sent Events stream of live updates for a signed-in person's browser, or their phone sending a `Bearer dash_device_…` header.
 * Events carry what the person-only read APIs answer, so API keys and anonymous callers are
 * refused. A stream receives the events of the workspace its person was acting in when it opened,
 * and those addressed to its person that name that workspace or name none; a person acting in no
 * workspace receives only their own that name none. The audience is never written into a frame.
 *
 * The session is checked again every `sessionCheckMilliseconds` while the stream is open, and the
 * stream ends once the person is no longer signed in, acts in another workspace than at open, has
 * left it, or can't be checked. `EventSource` then reconnects, into a 401 when signed out and into
 * a stream for the workspace they act in now otherwise. A client that falls more than
 * `maxBufferedBytes` behind is disconnected, and reconnects the same way.
 */
export class EventsRoutes {
  private readonly closers = new Set<() => void>();
  private readonly liveEvents: LiveEvents;
  private readonly members: SignedInMember;
  private readonly sessionCheckMilliseconds: number;

  constructor(props: z.input<typeof eventsRoutesPropsSchema>) {
    const parsed = eventsRoutesPropsSchema.parse(props);
    this.liveEvents = parsed.liveEvents;
    this.members = new SignedInMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
    this.sessionCheckMilliseconds = parsed.sessionCheckMilliseconds;
  }

  register(app: ZodFastifyInstance): void {
    app.addHook('preClose', async () => {
      for (const close of this.closers) {
        close();
      }
    });

    app.get('/events', async (request, reply) => {
      const viewer = await this.members.viewerOf(request);
      if (viewer === null) {
        throw new LiveEventsSignInRequiredError();
      }
      return this.stream({
        request,
        reply,
        audience: new CapturedWorkspaceAudience(viewer),
      });
    });
  }

  private stream(props: {
    request: FastifyRequest;
    reply: FastifyReply;
    audience: CapturedWorkspaceAudience;
  }): FastifyReply {
    const { request, reply, audience } = props;
    const stream = new PassThrough();
    stream.write('retry: 5000\n\n');

    const unsubscribe = this.liveEvents.subscribe((event) => {
      if (audience.includes(event)) {
        this.send(stream, this.format(event));
      }
    });
    const keepAlive = setInterval(() => {
      this.send(stream, ': keep-alive\n\n');
    }, keepAliveMilliseconds);
    const sessionCheck = setInterval(() => {
      void this.endUnlessSameWorkspace({ request, audience, close });
    }, this.sessionCheckMilliseconds);

    const close = (): void => {
      this.closers.delete(close);
      clearInterval(keepAlive);
      clearInterval(sessionCheck);
      unsubscribe();
      stream.end();
    };
    this.closers.add(close);
    request.raw.once('close', close);
    stream.once('close', close);

    return reply
      .headers({
        'cache-control': 'no-cache',
        'content-type': 'text/event-stream; charset=utf-8',
        'x-accel-buffering': 'no',
      })
      .send(stream);
  }

  /** Calls `close` when the request's session no longer belongs to a signed-in person acting in the workspace of `audience`, or can't be checked. */
  private async endUnlessSameWorkspace(props: {
    request: FastifyRequest;
    audience: CapturedWorkspaceAudience;
    close: () => void;
  }): Promise<void> {
    const viewer = await this.members.viewerOf(props.request).catch(() => null);
    if (viewer?.workspaceId !== props.audience.workspaceId) {
      props.close();
    }
  }

  private format(event: LiveEvent): string {
    return `event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`;
  }

  private send(stream: PassThrough, chunk: string): void {
    if (stream.writableLength > maxBufferedBytes) {
      stream.destroy();
      return;
    }
    stream.write(chunk);
  }
}
