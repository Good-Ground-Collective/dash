import { DBOS } from '@dbos-inc/dbos-sdk';
import pg from 'pg';
import { expect, vi } from 'vitest';

import { launchProject } from '#src/connections/__tests__/support/github-project-follow-support.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { InMemoryObjectiveOrphans } from '#src/objectives/__tests__/support/in-memory-objective-orphans.ts';
import { ObjectivesFixtures } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { Reconciling } from '#src/objectives/__tests__/support/reconciling.ts';
import { TrackedObjectiveOrphans } from '#src/objectives/services/objective-orphans/objective-orphans.ts';
import { ObjectiveReconcileWorkflows } from '#src/objectives/services/objective-reconcile-workflows/objective-reconcile-workflows.ts';
import { LiveObjectiveSyncAnnouncer } from '#src/objectives/services/objective-sync-announcer/objective-sync-announcer.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';

const settle = { timeout: 15_000, interval: 100 };

/** The read workflows on DBOS over the real reconcile, with its rows and tracker in memory. */
export class DbosReadEndingFixture {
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
  private launched: Promise<void> | undefined;

  /** Launches once, for the first suite that needs it, so another suite can hold DBOS before then. Does nothing without a database. */
  async launchOnce(serverUrl: string | null): Promise<void> {
    if (serverUrl !== null) {
      this.launched ??= this.launch(serverUrl);
      await this.launched;
    }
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

  private async launch(serverUrl: string): Promise<void> {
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
}
