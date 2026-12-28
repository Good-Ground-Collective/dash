import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { sql } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import {
  AgentRecordsDatabase,
  otherWorkspaceId,
  reporterIds,
} from '#src/agents/__tests__/support/agent-records-database.ts';
import { everyFoundingSessionFilter } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { SweepCutoffs } from '#src/agents/__tests__/fixtures/sweep-cutoffs.ts';

const databaseUrl = inject('databaseUrl');
const plugin = { id: 'dash-heartbeats@dash', version: '1.20.0' };
let store: AgentRecordsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await AgentRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_agent_session_plugins',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentSessionRepository plugin versions',
  () => {
    it('stores the plugin version a session reports and lists it for the bench', async () => {
      const database = AgentRecordsDatabase.required(store);
      await database.heartbeats.record(
        AgentRecordsDatabase.record({ sessionId: 'old', seq: 1, plugin }),
      );

      const listed = await database.sessions.listPluginsOnBench({
        workspaceId: foundingWorkspaceId,
        benchId: 'studio-mac',
        since: new Date(Date.now() - 24 * 60 * 60 * 1000),
      });

      expect(listed).toMatchObject([{ sessionId: 'old', plugin }]);
    });

    it('keeps the last reported version when a later heartbeat leaves it out, and takes a newer one', async () => {
      const database = AgentRecordsDatabase.required(store);
      const versionOf = async () =>
        (
          await database.sessions.listPluginsOnBench({
            workspaceId: foundingWorkspaceId,
            benchId: 'studio-mac',
            since: new Date(Date.now() - 24 * 60 * 60 * 1000),
          })
        )[0]?.plugin.version;
      await database.heartbeats.record(
        AgentRecordsDatabase.record({ sessionId: 's', seq: 1, plugin }),
      );
      await database.heartbeats.record(
        AgentRecordsDatabase.record({ sessionId: 's', seq: 2 }),
      );
      expect(await versionOf()).toBe('1.20.0');

      await database.heartbeats.record(
        AgentRecordsDatabase.record({
          sessionId: 's',
          seq: 3,
          plugin: { ...plugin, version: '1.21.0' },
        }),
      );

      expect(await versionOf()).toBe('1.21.0');
    });

    it('leaves out sessions that never reported a version, other benches and subagents', async () => {
      const database = AgentRecordsDatabase.required(store);
      const record = (
        payload: Parameters<typeof AgentRecordsDatabase.record>[0],
        benchId = 'studio-mac',
      ) =>
        database.heartbeats.record(
          AgentRecordsDatabase.record(payload, { benchId }),
        );
      await record({ sessionId: 'kept', seq: 1, plugin });
      await record({ sessionId: 'unreported', seq: 1 });
      await record({ sessionId: 'elsewhere', seq: 1, plugin }, 'other-mac');
      await record({ sessionId: 'only-child', seq: 1, agentId: 'a', plugin });

      const listed = await database.sessions.listPluginsOnBench({
        workspaceId: foundingWorkspaceId,
        benchId: 'studio-mac',
        since: new Date(0),
      });

      expect(listed.map(({ sessionId }) => sessionId)).toEqual(['kept']);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentSessionRepository open plugin sessions',
  () => {
    it('leaves out lost sessions and ones quiet since before the window, and lists a revived one', async () => {
      const database = AgentRecordsDatabase.required(store);
      for (const sessionId of ['lost', 'quiet', 'revived']) {
        await database.heartbeats.record(
          AgentRecordsDatabase.record({ sessionId, seq: 1, plugin }),
        );
      }
      await database.sessions.markSilent(SweepCutoffs.everythingSilent());
      await database.database.system.execute(
        sql`update agent_session set updated_at = now() - interval '2 days' where session_id = 'quiet'`,
      );
      await database.heartbeats.record(
        AgentRecordsDatabase.record({ sessionId: 'revived', seq: 2 }),
      );

      const listed = await database.sessions.listPluginsOnBench({
        workspaceId: foundingWorkspaceId,
        benchId: 'studio-mac',
        since: new Date(Date.now() - 24 * 60 * 60 * 1000),
      });

      expect(listed.map(({ sessionId }) => sessionId)).toEqual(['revived']);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentSessionRepository workspaces',
  () => {
    it('lists only the sessions of the asked workspace, each naming it', async () => {
      const database = AgentRecordsDatabase.required(store);
      await database.heartbeats.record(
        AgentRecordsDatabase.record({ sessionId: 'in-a', seq: 1 }),
      );
      await database.heartbeats.record(
        AgentRecordsDatabase.record(
          { sessionId: 'in-b', seq: 1 },
          { reportedBy: reporterIds.other, workspaceId: otherWorkspaceId },
        ),
      );

      const listed = await database.sessions.listUpdatedSince({
        since: new Date(0),
        workspaceId: otherWorkspaceId,
      });
      const heartbeats = await database.database.system.execute(
        sql`select session_id as "sessionId", workspace_id as "workspaceId" from agent_heartbeat order by session_id`,
      );

      expect(listed).toMatchObject([
        { sessionId: 'in-b', workspaceId: otherWorkspaceId },
      ]);
      expect(heartbeats.rows).toEqual([
        { sessionId: 'in-a', workspaceId: foundingWorkspaceId },
        { sessionId: 'in-b', workspaceId: otherWorkspaceId },
      ]);
    });

    it('lists only the asked workspace sessions for a bench id two workspaces hold', async () => {
      const database = AgentRecordsDatabase.required(store);
      await database.heartbeats.record(
        AgentRecordsDatabase.record({ sessionId: 'in-a', seq: 1, plugin }),
      );
      await database.heartbeats.record(
        AgentRecordsDatabase.record(
          { sessionId: 'in-b', seq: 1, plugin },
          { reportedBy: reporterIds.other, workspaceId: otherWorkspaceId },
        ),
      );
      const listedIn = async (workspaceId: string) =>
        (
          await database.sessions.listPluginsOnBench({
            workspaceId,
            benchId: 'studio-mac',
            since: new Date(0),
          })
        ).map(({ sessionId }) => sessionId);

      expect(await listedIn(foundingWorkspaceId)).toEqual(['in-a']);
      expect(await listedIn(otherWorkspaceId)).toEqual(['in-b']);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleAgentSessionRepository list order',
  () => {
    it('lists sessions that started at the same time by session id', async () => {
      const database = AgentRecordsDatabase.required(store);
      for (const sessionId of ['second', 'first']) {
        await database.heartbeats.record(
          AgentRecordsDatabase.record({ sessionId, seq: 1 }),
        );
      }
      await database.database.system.execute(
        sql`update agent_session set started_at = '2026-11-26T08:00:00Z'`,
      );

      const listed = await database.sessions.listUpdatedSince(
        everyFoundingSessionFilter,
      );

      expect(
        listed.map(({ sessionId }) => sessionId),
        'got the listed session ids, wanted them by id',
      ).toEqual(['first', 'second']);
    });
  },
);
