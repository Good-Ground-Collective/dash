import { PassThrough } from 'node:stream';

import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { LiveEventsSignInRequiredError } from '#src/live/errors.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import { MembershipCheckedDelivery } from '#src/live/services/membership-checked-delivery/membership-checked-delivery.ts';
import { CapturedWorkspaceAudience } from '#src/live/services/workspace-audience/workspace-audience.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { MembershipChanges } from '#src/workspaces/services/membership-changes/membership-changes.ts';
import { SignedInMember } from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

const eventsRoutesPropsSchema = z.object({
  liveEvents: z.custom<LiveEvents>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  membershipChanges: z.custom<Pick<MembershipChanges, 'onDeparture'>>(),
  sessionCheckMilliseconds: z.int().positive().default(60_000),
});

const keepAliveMilliseconds = 15_000;
const maxBufferedBytes = 1024 * 1024;

/**
 * `GET /events`: a Server-Sent Events stream of live updates for a signed-in person's browser, or their phone sending a `Bearer dash_device_…` header.
 * Events carry what the person-only read APIs answer, so API keys and anonymous callers are
 * refused. A stream receives the events of the workspace its person was acting in when it opened,
 * and those addressed to its person that name that workspace or name none; a person acting in no
 * workspace receives only their own that name none. The audience is never written into a frame. A
 * person event that names the stream's workspace is delivered only if its person is still a member
 * of it at that moment; see `MembershipCheckedDelivery`.
 *
 * The session is checked again every `sessionCheckMilliseconds` while the stream is open, and at
 * once when `membershipChanges` says its person left a workspace, and the
 * stream ends once the person is no longer signed in, acts in another workspace than at open, has
 * left it, or can't be checked. `EventSource` then reconnects, into a 401 when signed out and into
 * a stream for the workspace they act in now otherwise. A client that falls more than
 * `maxBufferedBytes` behind, counting what still waits on a membership check, is disconnected, and
 * reconnects the same way.
 */
export class EventsRoutes {
  private readonly closers = new Set<() => void>();
  private readonly rechecks = new Map<string, Set<() => Promise<void>>>();
  private readonly liveEvents: LiveEvents;
  private readonly members: SignedInMember;
  private readonly workspaces: Pick<WorkspaceRepository, 'membership'>;
  private readonly sessionCheckMilliseconds: number;

  constructor(props: z.input<typeof eventsRoutesPropsSchema>) {
    const parsed = eventsRoutesPropsSchema.parse(props);
    this.liveEvents = parsed.liveEvents;
    this.members = new SignedInMember({
      identity: parsed.identity,
      workspaces: parsed.workspaces,
    });
    this.workspaces = parsed.workspaces;
    this.sessionCheckMilliseconds = parsed.sessionCheckMilliseconds;
    parsed.membershipChanges.onDeparture(async ({ userIds }) => {
      await Promise.all(
        userIds
          .flatMap((userId) => [...(this.rechecks.get(userId) ?? [])])
          .map((recheck) => recheck()),
      );
    });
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
        userId: viewer.userId,
        audience: new CapturedWorkspaceAudience(viewer),
      });
    });
  }

  private stream(props: {
    request: FastifyRequest;
    reply: FastifyReply;
    userId: string;
    audience: CapturedWorkspaceAudience;
  }): FastifyReply {
    const { request, reply, userId, audience } = props;
    const stream = new PassThrough();
    stream.write('retry: 5000\n\n');

    const delivery = new MembershipCheckedDelivery({
      userId,
      workspaces: this.workspaces,
      format: (event) => this.format(event),
      write: (frame) => this.send(stream, frame),
      unreadBytes: () => stream.writableLength,
      maxBufferedBytes,
      overflow: () => stream.destroy(),
      fail: (error) => {
        request.log.error(
          { err: error },
          'Ending an event stream whose membership could not be read',
        );
        close();
      },
    });
    const unsubscribe = this.liveEvents.subscribe((event) => {
      if (audience.includes(event)) {
        delivery.deliver(event);
      }
    });
    const keepAlive = setInterval(() => {
      this.send(stream, ': keep-alive\n\n');
    }, keepAliveMilliseconds);
    const recheck = (): Promise<void> =>
      this.endUnlessSameWorkspace({ request, audience, close });
    const sessionCheck = setInterval(() => {
      void recheck();
    }, this.sessionCheckMilliseconds);

    const close = (): void => {
      delivery.stop();
      this.closers.delete(close);
      this.forget({ userId, recheck });
      clearInterval(keepAlive);
      clearInterval(sessionCheck);
      unsubscribe();
      stream.end();
    };
    this.closers.add(close);
    this.remember({ userId, recheck });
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

  private remember(props: {
    userId: string;
    recheck: () => Promise<void>;
  }): void {
    const open = this.rechecks.get(props.userId) ?? new Set();
    this.rechecks.set(props.userId, open.add(props.recheck));
  }

  private forget(props: {
    userId: string;
    recheck: () => Promise<void>;
  }): void {
    const open = this.rechecks.get(props.userId);
    open?.delete(props.recheck);
    if (open?.size === 0) {
      this.rechecks.delete(props.userId);
    }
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
