import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { IsolationServer } from '#src/workspaces/__tests__/support/isolation/isolation-server.ts';
import {
  liveEventKinds,
  unnamedWorkspacePublishers,
} from '#src/workspaces/__tests__/support/isolation/live/live-event-kinds.ts';
import { OpenedStream } from '#src/workspaces/__tests__/support/isolation/live/opened-stream.ts';
import { SourceLiveEvents } from '#src/workspaces/__tests__/support/isolation/live/source-live-events.ts';
import {
  cyId,
  type IsolationSide,
} from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';
import { IsolationWorld } from '#src/workspaces/__tests__/support/isolation/world/isolation-world.ts';
import type { Person } from '#src/workspaces/__tests__/support/isolation/world/person.ts';

const databaseUrl = inject('databaseUrl');

/** Each case empties and refills every table, which can outlast the default limits when the whole suite runs at once. */
const limits = { testTimeout: 60_000, hookTimeout: 60_000 };
vi.setConfig(limits);
const kinds = Object.entries(liveEventKinds);

describe('the live event kinds', () => {
  it('lists every kind the source publishes', () => {
    expect(SourceLiveEvents.kinds()).toEqual(
      Object.keys(liveEventKinds).sort(),
    );
  });

  it('has a person’s event name its workspace unless it is about none', () => {
    expect(SourceLiveEvents.unnamedWorkspacePublishers()).toEqual(
      unnamedWorkspacePublishers,
    );
  });
});

class Published {
  /** Everything about `side`: each workspace kind, and each person kind naming it, for each recipient. */
  static about(side: IsolationSide, recipients: string[]): LiveEvent[] {
    return kinds.flatMap<LiveEvent>(([type, audience]) => {
      const data = { about: `${side.marker} ${type}` };
      const { workspaceId } = side;
      if (audience === 'workspace') {
        return [{ type, data, audience: { kind: 'workspace', workspaceId } }];
      }
      if (audience === 'person') {
        return [];
      }
      return recipients.map((userId) => ({
        type,
        data,
        audience: { kind: 'person', userId, workspaceId },
      }));
    });
  }
}

let server: IsolationServer;
let world: IsolationWorld;
const streams = new Map<Person, OpenedStream>();

beforeAll(async () => {
  if (databaseUrl === null) {
    return;
  }
  server = await IsolationServer.start({
    serverUrl: databaseUrl,
    name: 'dash_test_workspace_live_isolation',
  });
  world = new IsolationWorld({ database: server.database });
  await world.reset();
  const url = `${await server.app.listen({ port: 0, host: '127.0.0.1' })}/events`;
  const name = await server.cookieName();
  const secret = server.modules.config.authSecret;
  for (const person of ['ada', 'bea', 'cy'] as const) {
    const cookie = await world.cookie({ person, name, secret });
    streams.set(person, await OpenedStream.open({ url, cookie }));
  }
}, 120_000);

afterAll(async () => {
  for (const stream of streams.values()) {
    stream.close();
  }
  await server?.stop();
});

describe.skipIf(databaseUrl === null)('live streams across workspaces', () => {
  it('gives a stream opened in B nothing of A’s, and A’s member all of it', async () => {
    const { a, b } = world;
    const events = Published.about(a, [a.ownerId, b.ownerId, cyId]);
    for (const event of events) {
      server.modules.sources.liveEvents.publish(event);
    }
    for (const side of [a, b]) {
      server.modules.sources.liveEvents.publish({
        type: 'marker.sent',
        audience: { kind: 'workspace', workspaceId: side.workspaceId },
        data: 'done',
      });
    }
    await vi.waitFor(() => {
      for (const stream of streams.values()) {
        expect(stream.received()).toContain('marker.sent');
      }
    });

    for (const person of ['bea', 'cy'] as const) {
      expect(streams.get(person)?.received()).not.toContain(a.marker);
    }
    const ada = streams.get('ada')?.received() ?? '';
    expect(
      kinds
        .filter(([, audience]) => audience !== 'person')
        .filter(([type]) => !ada.includes(`${a.marker} ${type}"`))
        .map(([type]) => type),
    ).toEqual([]);
  });
});
