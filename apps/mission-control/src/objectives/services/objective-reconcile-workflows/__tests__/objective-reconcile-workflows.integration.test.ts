import { DBOS } from '@dbos-inc/dbos-sdk';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';

import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import {
  connectedSources,
  DbosConnectFixture,
} from '#src/objectives/__tests__/support/connect/dbos-connect-fixture.ts';
import { DbosReadEndingFixture } from '#src/objectives/__tests__/support/read-endings/dbos-read-ending-fixture.ts';
import { adaId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const settle = { timeout: 15_000, interval: 100 };

describe.skipIf(databaseUrl === null)('A connect on DBOS', () => {
  const fixture = new DbosConnectFixture();

  beforeAll(async () => {
    if (databaseUrl !== null) {
      await fixture.launch({ databaseUrl, database: 'dash_test_connect' });
    }
  });

  afterAll(async () => {
    await fixture.stop();
    await DBOS.shutdown({ deregister: true });
  });

  it('reads the workspace’s never-read connections, whoever added them, leaves one read moments ago to the throttled refresh and reads none of another workspace’s', async () => {
    const { adas, colleagues, justRead } = connectedSources;

    await fixture.connect({ userId: adaId, workspaceId: foundingWorkspaceId });

    await vi.waitFor(async () => {
      expect(
        await fixture.workflowsOf('objectiveReconcilePerson'),
      ).toMatchObject([{ status: 'SUCCESS' }]);
      expect(fixture.read.toSorted()).toEqual([adas, colleagues]);
    }, settle);
    const started = await fixture.workflowsOf('objectiveReconcileConnection');
    expect(started.map(({ connectionId }) => connectionId).toSorted()).toEqual([
      adas,
      colleagues,
    ]);
    expect(await fixture.workflowsOf('objectiveRefreshConnection')).toEqual([
      { connectionId: justRead, status: 'DELAYED' },
    ]);
  }, 30_000);
});

const reading = new DbosReadEndingFixture();
afterAll(async () => {
  await reading.stop();
});

describe.skipIf(databaseUrl === null)('Objective read endings on DBOS', () => {
  beforeAll(async () => {
    await reading.launchOnce(databaseUrl);
  });

  it('announces a synced read, and reads again at once when asked', async () => {
    const connectionId = reading.connection();

    await reading.read(connectionId);
    const events = await reading.read(connectionId);

    expect(events.map(({ data }) => data)).toMatchObject([
      { status: 'synced', message: null },
      { status: 'synced', message: null },
    ]);
  }, 30_000);

  it('announces a read skipped by a rate-limit pause', async () => {
    const connectionId = reading.connection();
    await reading.reconciling.pauses.pause({
      connectionId,
      until: new Date('2099-01-01T12:30:00.000Z'),
    });

    expect(await reading.read(connectionId)).toMatchObject([
      {
        data: {
          status: 'skipped',
          message: expect.stringContaining('after 12:30 UTC'),
        },
      },
    ]);
  }, 30_000);

  it('announces a read a newer one overtook', async () => {
    const connectionId = reading.connection();
    await reading.reconciling.records.replace({
      connectionId,
      records: InMemoryObjectiveRecords.empty(),
      truncated: false,
      droppedKeys: [],
      syncedAt: new Date('2099-01-01T00:00:00.000Z'),
    });

    expect(await reading.read(connectionId)).toMatchObject([
      { data: { status: 'stale' } },
    ]);
  }, 30_000);
});

describe.skipIf(databaseUrl === null)('Objective read failures on DBOS', () => {
  beforeAll(async () => {
    await reading.launchOnce(databaseUrl);
  });

  it('announces a failed read with the shown text, never the raw error', async () => {
    const connectionId = reading.connection();
    reading.reconciling.tracker.failure = new Error('secret request details');

    const events = await reading.read(connectionId);
    reading.reconciling.tracker.failure = null;

    expect(events).toMatchObject([
      {
        data: {
          status: 'failed',
          message:
            'Reading the tracker failed. Dash tries again at the next sync.',
        },
      },
    ]);
  }, 30_000);

  it('announces a read that gave up after its retries', async () => {
    const connectionId = reading.connection();
    await reading.reconciling.records.recordFailure({
      connectionId,
      error: 'An earlier read’s error.',
      attemptedAt: new Date(),
    });
    const broken = vi
      .spyOn(reading.reconciling.pauses, 'pausedUntil')
      .mockRejectedValue(new Error('database down'));

    const events = await reading.read(connectionId);
    broken.mockRestore();

    expect(events).toMatchObject([
      {
        data: {
          status: 'failed',
          message:
            'Reading the tracker failed. Dash tries again at the next sync.',
        },
      },
    ]);
  }, 30_000);
});

describe.skipIf(databaseUrl === null)('Objective read give-up on DBOS', () => {
  beforeAll(async () => {
    await reading.launchOnce(databaseUrl);
  });

  it('fails with the read’s error when announcing it fails too', async () => {
    const connectionId = reading.connection();
    const brokenRead = vi
      .spyOn(reading.reconciling.pauses, 'pausedUntil')
      .mockRejectedValue(new Error('database down'));
    const brokenAnnounce = vi
      .spyOn(reading.reconciling.records, 'stateOf')
      .mockRejectedValue(new Error('announce down'));
    const warn = vi.spyOn(DBOS.logger, 'warn');

    const events = await reading.read(connectionId);
    brokenRead.mockRestore();
    brokenAnnounce.mockRestore();

    const failed = await DBOS.listWorkflows({
      workflowName: 'objectiveReconcileConnection',
      status: 'ERROR',
      loadInput: true,
      loadOutput: true,
    });
    const own = failed.find(({ input }) => input?.[0] === connectionId);
    expect(events).toEqual([]);
    expect(String(own?.error)).toContain('database down');
    expect(String(own?.error)).not.toContain('announce down');
    expect(warn.mock.calls.map(([logged]) => logged)).toContainEqual(
      expect.stringContaining(
        `abandoned read of connection ${connectionId} failed`,
      ),
    );
    warn.mockRestore();
  }, 30_000);
});

describe.skipIf(databaseUrl === null)('Objective read attach on DBOS', () => {
  beforeAll(async () => {
    await reading.launchOnce(databaseUrl);
  });

  it('attaches a second request to the running read', async () => {
    const connectionId = reading.connection();
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { snapshot } = reading.reconciling.tracker;
    const read = vi
      .spyOn(reading.reconciling.tracker, 'read')
      .mockImplementation(async () => {
        await gate;
        return snapshot;
      });

    await reading.workflows.syncConnection({ connectionId });
    await vi.waitFor(() => {
      expect(read).toHaveBeenCalledTimes(1);
    }, settle);
    await reading.workflows.syncConnection({ connectionId });
    release();
    const events = await reading.finished(connectionId);

    expect(read).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(1);
    read.mockRestore();
  }, 30_000);
});
