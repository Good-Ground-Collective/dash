import { z } from 'zod';

import {
  harnessWebOrigin,
  ServiceAccountHarness,
} from '#src/auth/__tests__/support/service-account-harness.ts';
import { LiveModule } from '#src/live/module.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { InProcessMembershipChanges } from '#src/workspaces/services/membership-changes/membership-changes.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';

export const sessionCheckMilliseconds = 1_000;

export type LiveReader = ReadableStreamDefaultReader<Uint8Array>;

export const sharedFrame =
  'event: objective.updated\ndata: {"id":"shared"}\n\n';
export const markerFrame = 'event: briefing.ready\ndata: {"id":"marker"}\n\n';

const liveHarnessPropsSchema = z.object({
  accounts: z.instanceof(ServiceAccountHarness),
  membershipChanges: z.instanceof(InProcessMembershipChanges),
  liveEvents: z.instanceof(InProcessLiveEvents),
  app: z.custom<ZodFastifyInstance>(),
  address: z.url(),
  cookie: z.string().min(1),
  colleagueCookie: z.string().min(1),
  apiKey: z.string().min(1),
});

/** Mission Control with auth and live events, listening on a free port, with the cookies of Ada and their colleague Linus, who share a workspace, and an agent's API key. Both sign in before any request, because the memory adapter may replace the tables a request touches. Sessions are checked every `sessionCheckMilliseconds`. */
export class LiveHarness {
  readonly accounts: ServiceAccountHarness;
  readonly membershipChanges: InProcessMembershipChanges;
  readonly liveEvents: InProcessLiveEvents;
  readonly app: ZodFastifyInstance;
  readonly address: string;
  readonly cookie: string;
  readonly colleagueCookie: string;
  readonly apiKey: string;

  private constructor(props: z.input<typeof liveHarnessPropsSchema>) {
    const parsed = liveHarnessPropsSchema.parse(props);
    this.accounts = parsed.accounts;
    this.membershipChanges = parsed.membershipChanges;
    this.liveEvents = parsed.liveEvents;
    this.app = parsed.app;
    this.address = parsed.address;
    this.cookie = parsed.cookie;
    this.colleagueCookie = parsed.colleagueCookie;
    this.apiKey = parsed.apiKey;
  }

  async open(props: {
    headers: Record<string, string>;
    signal?: AbortSignal;
  }): Promise<Response> {
    return fetch(`${this.address}/events`, {
      headers: props.headers,
      signal: props.signal ?? null,
    });
  }

  /** Opens a stream for `cookie` and reads past its opening frame. */
  async watch(cookie: string): Promise<LiveReader> {
    const response = await this.open({ headers: { cookie } });
    const reader = response.body?.getReader();
    if (reader === undefined || response.status !== 200) {
      throw new TypeError(`No stream opened: ${response.status}`);
    }
    await reader.read();
    return reader;
  }

  /** Switches Ada, whose cookie this is, to a new workspace of their own. */
  async moveAdaToNewWorkspace(): Promise<void> {
    const workspace = await this.accounts.workspaces.create({
      name: 'Somewhere else',
      ownerUserId: this.accounts.personIdOf({ email: 'ada@example.com' }),
    });
    await this.accounts.auth.identity.switchWorkspace({
      headers: new Headers({ cookie: this.cookie }),
      workspaceId: workspace.id,
    });
  }

  /**
   * Opens Ada's stream in the founding workspace, another once she has moved to a new workspace,
   * and one for Grace acting in none. Publishes each of `events` to the person it names, then a
   * marker to each person naming no workspace, and answers the frames each stream got.
   */
  async framesOfPersonEvents(
    events: (props: {
      adaId: string;
      graceId: string;
      movedToId: string;
    }) => { userId: string; workspaceId: string; id: string }[],
  ): Promise<string[]> {
    const adaId = this.accounts.personIdOf({ email: 'ada@example.com' });
    const founding = await this.watch(this.cookie);
    await this.moveAdaToNewWorkspace();
    const movedTo = (
      await this.accounts.workspaces.listForPerson({ userId: adaId })
    ).at(-1);
    const moved = await this.watch(this.cookie);
    const unplacedCookie = await this.accounts.signIn({
      email: 'grace@example.com',
      inNoWorkspace: true,
    });
    const unplaced = await this.watch(unplacedCookie);
    const graceId = this.accounts.personIdOf({ email: 'grace@example.com' });

    const published = events({ adaId, graceId, movedToId: movedTo?.id ?? '' });
    for (const { userId, workspaceId, id } of published) {
      this.liveEvents.publish({
        type: 'briefing.ready',
        audience: { kind: 'person', userId, workspaceId },
        data: { id },
      });
    }
    for (const userId of [adaId, graceId]) {
      this.liveEvents.publish({
        type: 'briefing.ready',
        audience: { kind: 'person', userId },
        data: { id: 'marker' },
      });
    }

    return Promise.all(
      [founding, moved, unplaced].map(async (reader) => {
        const frames = await LiveHarness.readThrough(reader, 'marker');
        await reader.cancel();
        return frames;
      }),
    );
  }

  /** Publishes a workspace event, then a person event to `userId` that marks where the frames end, and answers what `reader` got through the marker. */
  async framesOfWorkspaceEvent(props: {
    reader: LiveReader;
    userId: string;
    workspaceId: string;
  }): Promise<string> {
    this.liveEvents.publish({
      type: 'objective.updated',
      audience: { kind: 'workspace', workspaceId: props.workspaceId },
      data: { id: 'shared' },
    });
    this.liveEvents.publish({
      type: 'briefing.ready',
      audience: { kind: 'person', userId: props.userId },
      data: { id: 'marker' },
    });
    return LiveHarness.readThrough(props.reader, 'marker');
  }

  /** The frame of a `briefing.ready` event whose data is `id`. */
  static frameOf(id: string): string {
    return `event: briefing.ready\ndata: {"id":"${id}"}\n\n`;
  }

  /** Reads from `reader` until the text received contains `marker`, and answers all of it. */
  static async readThrough(
    reader: ReadableStreamDefaultReader<Uint8Array> | undefined,
    marker: string,
  ): Promise<string> {
    const decoder = new TextDecoder();
    let received = '';
    while (!received.includes(marker)) {
      const chunk = await reader?.read();
      if (chunk === undefined || chunk.done) {
        break;
      }
      received += decoder.decode(chunk.value, { stream: true });
    }
    return received;
  }

  static async start(): Promise<LiveHarness> {
    const accounts = new ServiceAccountHarness();
    const liveEvents = new InProcessLiveEvents();
    const membershipChanges = new InProcessMembershipChanges();
    const app = await new HttpServer({
      config: {
        corsOrigins: [harnessWebOrigin],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        accounts.auth,
        new LiveModule({
          liveEvents,
          identity: accounts.auth.identity,
          workspaces: accounts.workspaces,
          membershipChanges,
          sessionCheckMilliseconds,
        }),
      ],
    }).build();
    const cookie = await accounts.signIn();
    const colleagueCookie = await accounts.signIn({
      email: 'linus@example.com',
    });
    const created = await accounts.createAccount({
      cookie,
      account: {
        kind: 'agent',
        name: 'CI reviewer',
        agentName: 'ci-reviewer',
        description: 'Runs in GitHub Actions',
        scopes: ['heartbeat:write'],
      },
    });

    return new LiveHarness({
      accounts,
      membershipChanges,
      liveEvents,
      app,
      address: await app.listen({ host: '127.0.0.1', port: 0 }),
      cookie,
      colleagueCookie,
      apiKey: created.apiKey.secret,
    });
  }
}
