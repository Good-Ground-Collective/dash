import { DBOS } from '@dbos-inc/dbos-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';

import { launchProject } from '#src/connections/__tests__/support/github-project-follow-support.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { InMemoryObjectiveRecords } from '#src/objectives/__tests__/support/in-memory-objectives.ts';
import { InMemoryObjectiveOrphans } from '#src/objectives/__tests__/support/in-memory-objective-orphans.ts';
import { ObjectivesFixtures } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { Reconciling } from '#src/objectives/__tests__/support/reconciling.ts';
import { TrackedObjectiveOrphans } from '#src/objectives/services/objective-orphans/objective-orphans.ts';
import { ObjectiveReconcileWorkflows } from '#src/objectives/services/objective-reconcile-workflows/objective-reconcile-workflows.ts';
import { LiveObjectiveSyncAnnouncer } from '#src/objectives/services/objective-sync-announcer/objective-sync-announcer.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';

const databaseUrl = inject('databaseUrl');
const settle = { timeout: 15_000, interval: 100 };

/** The read workflows on DBOS over the real reconcile, with its rows and tracker in memory. */
class Reading {
  readonly reconciling = new Reconciling();
  readonly published: LiveEvent[] = [];
  readonly liveEvents = new InProcessLiveEvents();
  readonly workflows = new ObjectiveReconcileWorkflows({
    reconcile: this.reconciling.reconcile,
    orphans: new TrackedObjectiveOrphans({
      orphans: new InMemoryObjectiveOrphans(),
    }),
    announcer: new LiveObjectiveSyncAnnouncer({
      liveEvents: this.liveEvents,
      syncStates: this.reconciling.records,
      pauses: this.reconciling.pauses,
    }),
  });
  private runtime: DbosWorkflowRuntime | undefined;
  private connections = 0;

  async launch(serverUrl: string): Promise<void> {
    const name = 'dash_test_objective_sync_finish';
    const url = new URL(serverUrl);
    const server = new pg.Client({ connectionString: url.toString() });
    await server.connect();
    try {
      await server.query(`drop database if exists ${name} with (force)`);
    } finally {
      await server.end();
    }
    url.pathname = `/${name}`;

    this.liveEvents.subscribe((event) => this.published.push(event));
    this.workflows.registerWorkflows();
    this.runtime = new DbosWorkflowRuntime({
      databaseUrl: url.toString(),
      logLevel: 'error',
    });
    await this.runtime.launch();
    await this.workflows.activate();
  }

  async stop(): Promise<void> {
    await this.runtime?.shutdown();
  }

  /** A connection of its own for one test, so no test attaches to another's read. */
  connection(): string {
    this.connections += 1;
    const connectionId = `10000000-0000-4000-8000-0000000001${String(this.connections).padStart(2, '0')}`;
    this.reconciling.records.add(ObjectivesFixtures.target({ connectionId }));
    this.reconciling.follows.rows.set(connectionId, [launchProject]);
    return connectionId;
  }

  async finished(connectionId: string) {
    await vi.waitFor(async () => {
      expect(
        await DBOS.listWorkflows({ status: ['ENQUEUED', 'PENDING'] }),
      ).toEqual([]);
    }, settle);
    return this.published.filter(
      ({ type, data }) =>
        type === 'objectives.sync.finished' &&
        JSON.stringify(data).includes(connectionId),
    );
  }

  async read(connectionId: string) {
    await this.workflows.syncConnection({ connectionId });
    return this.finished(connectionId);
  }
}

const reading = new Reading();

beforeAll(async () => {
  if (databaseUrl !== null) {
    await reading.launch(databaseUrl);
  }
});

afterAll(async () => {
  await reading.stop();
});

describe.skipIf(databaseUrl === null)('Objective read endings on DBOS', () => {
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
