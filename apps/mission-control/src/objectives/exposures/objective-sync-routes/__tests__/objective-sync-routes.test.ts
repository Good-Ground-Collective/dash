import { describe, expect, it, vi } from 'vitest';

import type { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import {
  adaId,
  fixedNow,
  graceId,
  linusId,
  otherWorkspaceId,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';
import { Served } from '#src/objectives/__tests__/support/served-objectives.ts';
import { ObjectiveSyncRoutes } from '#src/objectives/exposures/objective-sync-routes/objective-sync-routes.ts';
import { WindowObjectiveSyncCooldown } from '#src/objectives/services/objective-sync-now/objective-sync-cooldown.ts';
import { CooledObjectiveSyncNow } from '#src/objectives/services/objective-sync-now/objective-sync-now.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';
import { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

Served.install();

const homeWorkspaces = new Map([
  [adaId, foundingWorkspaceId],
  [linusId, foundingWorkspaceId],
  [graceId, otherWorkspaceId],
]);

const workspaces = new InMemoryWorkspaces({
  members: [...homeWorkspaces].map(([userId, workspaceId]) => ({
    workspaceId,
    userId,
    role: 'member' as const,
    lastUsedAt: null,
    createdAt: fixedNow,
  })),
});

/** The route over a synced harness's rows, recording each read it starts. */
class Syncing {
  static async serve(
    records: InMemoryObjectiveRecords,
    enqueue: () => Promise<void> = async () => {},
  ) {
    const started: string[] = [];
    const routes = new ObjectiveSyncRoutes({
      identity: {
        session: async ({ headers }) => {
          const userId = /session=(?<id>[\w-]+)/u.exec(
            headers.get('cookie') ?? '',
          )?.groups?.['id'];
          return userId === undefined
            ? null
            : {
                principalId: userId,
                kind: 'user',
                expiresAt: fixedNow,
                workspaceId: homeWorkspaces.get(userId) ?? null,
              };
        },
      },
      workspaces,
      syncNow: new CooledObjectiveSyncNow({
        reader: records,
        cooldown: new WindowObjectiveSyncCooldown(),
        workflows: {
          syncConnection: async ({ connectionId }) => {
            await enqueue();
            started.push(connectionId);
          },
        },
      }),
    });
    const app = await new HttpServer({
      config: {
        corsOrigins: [BrowserOrigin.DASH_ORIGIN],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [
        BrowserOrigin.stamping(BrowserOrigin.DASH_ORIGIN),
        { plugin: async (server) => routes.register(server) },
      ],
    }).build();
    const sync = async (id: string, userId: string | null = adaId) =>
      app.inject({
        method: 'POST',
        url: `/objectives/${id}/sync`,
        headers: userId === null ? {} : ObjectivesHarness.cookie(userId),
      });
    return { started, sync };
  }
}

describe('POST /objectives/:id/sync', () => {
  it.each(['PVT_launch', 'E1'])(
    'answers 202 and reads the connection holding %s',
    async (id) => {
      const { records } = await Served.synced();
      const { sync, started } = await Syncing.serve(records);

      const response = await sync(id);

      expect(response.statusCode).toBe(202);
      expect(response.json()).toEqual({
        connectionId: ownedId,
        startedAt: fixedNow.toISOString(),
      });
      expect(started).toEqual([ownedId]);
    },
  );

  it.each([
    ['an objective that doesn’t exist', 'PVT_missing', adaId],
    ['an objective to someone outside its workspace', 'PVT_launch', graceId],
  ])('answers 404 for %s and reads nothing', async (_label, id, userId) => {
    const { records } = await Served.synced();
    const { sync, started } = await Syncing.serve(records);

    const response = await sync(id, userId);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'OBJECTIVE_NOT_FOUND' });
    expect(started).toEqual([]);
  });
});

describe('POST /objectives/:id/sync by members of a workspace', () => {
  it('lets another member of the workspace read a connection they didn’t make', async () => {
    const { records } = await Served.synced();
    const { sync, started } = await Syncing.serve(records);

    const response = await sync('PVT_launch', linusId);

    expect(response.statusCode).toBe(202);
    expect(response.json()).toMatchObject({ connectionId: ownedId });
    expect(started).toEqual([ownedId]);
  });

  it('shares a connection’s cooldown across the workspace’s members', async () => {
    const { records } = await Served.synced();
    const { sync, started } = await Syncing.serve(records);
    await sync('PVT_launch', adaId);

    const refused = await sync('PVT_launch', linusId);

    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toMatchObject({ code: 'OBJECTIVE_SYNC_COOLDOWN' });
    expect(started).toEqual([ownedId]);
  });
});

describe('POST /objectives/:id/sync refusals', () => {
  it('needs a signed-in person', async () => {
    const { records } = await Served.synced();
    const { sync } = await Syncing.serve(records);

    expect((await sync('PVT_launch', null)).statusCode).toBe(401);
  });

  it('answers 429 for the connection until a minute has passed', async () => {
    const { records } = await Served.synced();
    const { sync, started } = await Syncing.serve(records);
    await sync('PVT_launch');
    vi.setSystemTime(new Date(fixedNow.getTime() + 20_000));

    const refused = await sync('E1');

    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toMatchObject({
      code: 'OBJECTIVE_SYNC_COOLDOWN',
      retryAfterSeconds: 40,
    });
    expect(refused.headers['retry-after']).toBe('40');
    vi.setSystemTime(new Date(fixedNow.getTime() + 60_000));
    expect((await sync('E1')).statusCode).toBe(202);
    expect(started).toHaveLength(2);
  });
});

describe('POST /objectives/:id/sync after a failed enqueue', () => {
  it('lets the person retry at once when the read couldn’t be enqueued', async () => {
    const { records } = await Served.synced();
    const enqueue = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('queue down'))
      .mockResolvedValue();
    const { sync, started } = await Syncing.serve(records, enqueue);

    expect((await sync('PVT_launch')).statusCode).toBe(500);
    expect((await sync('PVT_launch')).statusCode).toBe(202);
    expect((await sync('PVT_launch')).statusCode).toBe(429);
    expect(started).toEqual([ownedId]);
  });
});

describe('ObjectivesModule sync route', () => {
  it('is served by the objectives module', async () => {
    const harness = await Served.synced();

    const response = await (
      await harness.start()
    ).inject({
      method: 'POST',
      url: '/objectives/PVT_missing/sync',
      headers: ObjectivesHarness.cookie(adaId),
    });

    expect(response.json()).toMatchObject({ code: 'OBJECTIVE_NOT_FOUND' });
  });
});
