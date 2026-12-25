import { DBOS } from '@dbos-inc/dbos-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { z } from 'zod';

import { InMemoryConnectionRepository } from '#src/connections/__tests__/support/in-memory-connections.ts';
import { HeldReconcile } from '#src/github-feed/__tests__/support/held-reconcile.ts';
import { InMemorySyncRequestRepository } from '#src/github-feed/__tests__/support/in-memory-sync-requests.ts';
import { LiveGithubFeedAnnouncement } from '#src/github-feed/services/github-feed-announcement/github-feed-announcement.ts';
import {
  GithubGuestReconcileWorkflows,
  githubGuestReconcileScheduleName,
} from '#src/github-feed/services/github-guest-reconcile-workflows/github-guest-reconcile-workflows.ts';
import {
  GithubReconcileWorkflows,
  githubReconcileScheduleName,
} from '#src/github-feed/services/github-reconcile-workflows/github-reconcile-workflows.ts';
import { RecordedGithubSyncRequests } from '#src/github-feed/services/github-sync-requests/github-sync-requests.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';
import { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';

const databaseUrl = inject('databaseUrl');
const settle = { timeout: 15_000, interval: 100 };
const guestQueue = 'github-guest-reconcile';
const guestSchedule = githubGuestReconcileScheduleName;
const readInputSchema = z.tuple([z.string()]);

/** One reconcile shared by the owned and guest workflows. The owned 15-minute schedule is paused in `beforeAll`, so only reads a test starts reach it; otherwise it could read the owned connection the guest-schedule test sets due. */
const reconcile = new HeldReconcile();
const workflows = new GithubReconcileWorkflows({
  reconcile,
  syncRequests: new RecordedGithubSyncRequests({
    connections: new InMemoryConnectionRepository(),
    requests: new InMemorySyncRequestRepository(),
  }),
  announcement: new LiveGithubFeedAnnouncement({
    liveEvents: new InProcessLiveEvents(),
    workspaces: new InMemoryWorkspaces(),
  }),
});
const guestWorkflows = new GithubGuestReconcileWorkflows({
  reconcile,
  reads: workflows,
});
let runtime: DbosWorkflowRuntime | undefined;

class GuestReads {
  static async queuedOn(connectionId: string) {
    const reads = await DBOS.listWorkflows({
      workflowName: 'githubReconcileConnection',
      loadInput: true,
    });
    return reads
      .filter(
        (read) =>
          readInputSchema.safeParse(read.input).data?.[0] === connectionId,
      )
      .map(({ queueName }) => queueName);
  }
}

beforeAll(async () => {
  if (databaseUrl === null) {
    return;
  }
  const url = new URL(databaseUrl);
  const server = new pg.Client({ connectionString: url.toString() });
  await server.connect();
  try {
    await server.query(
      'drop database if exists dash_test_github_guest_reconcile_workflows with (force)',
    );
  } finally {
    await server.end();
  }
  url.pathname = '/dash_test_github_guest_reconcile_workflows';
  workflows.registerWorkflows();
  guestWorkflows.registerWorkflows();
  runtime = new DbosWorkflowRuntime({
    databaseUrl: url.toString(),
    logLevel: 'error',
  });
  await runtime.launch();
  await workflows.activate();
  await guestWorkflows.activate();
  await DBOS.pauseSchedule(githubReconcileScheduleName);
});

afterAll(async () => {
  reconcile.release();
  await runtime?.shutdown();
});

describe.skipIf(databaseUrl === null)(
  'GithubReconcileWorkflows guest connections',
  () => {
    it('schedules a read of the due guest connections every five minutes', async () => {
      expect(await DBOS.getSchedule(guestSchedule)).toMatchObject({
        schedule: '0 */5 * * * *',
      });
    });

    it('reads each due guest connection on the guest queue, and no owned one on that schedule', async () => {
      reconcile.guestDue = ['guest-due'];
      reconcile.due = ['owned-due'];

      await DBOS.triggerSchedule(guestSchedule);
      await vi.waitFor(() => {
        expect(reconcile.synced).toContain('guest-due');
      }, settle);
      reconcile.release();

      expect(await GuestReads.queuedOn('guest-due')).toEqual([guestQueue]);
      expect(reconcile.synced).not.toContain('owned-due');
    }, 60_000);

    it('reads a person’s guest connections on the guest queue and their owned ones on the owned queue', async () => {
      reconcile.guestIds = ['guest-of-person'];

      await workflows.syncPerson({ userId: 'ada' });
      await vi.waitFor(() => {
        expect(reconcile.synced).toContain('guest-of-person');
        expect(reconcile.synced).toContain('acme');
      }, settle);
      reconcile.release();

      expect(await GuestReads.queuedOn('guest-of-person')).toEqual([
        guestQueue,
      ]);
      expect(await GuestReads.queuedOn('acme')).toEqual(['github-reconcile']);
    }, 60_000);
  },
);
