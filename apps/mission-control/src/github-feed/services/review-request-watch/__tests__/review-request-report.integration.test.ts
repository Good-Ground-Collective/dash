import { DBOS } from '@dbos-inc/dbos-sdk';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';

import { InMemoryConnectionRepository } from '#src/connections/__tests__/support/in-memory-connections.ts';
import { HeldReconcile } from '#src/github-feed/__tests__/support/held-reconcile.ts';
import { InMemorySyncRequestRepository } from '#src/github-feed/__tests__/support/in-memory-sync-requests.ts';
import { LiveGithubFeedAnnouncement } from '#src/github-feed/services/github-feed-announcement/github-feed-announcement.ts';
import { GithubReconcileWorkflows } from '#src/github-feed/services/github-reconcile-workflows/github-reconcile-workflows.ts';
import { RecordedGithubSyncRequests } from '#src/github-feed/services/github-sync-requests/github-sync-requests.ts';
import type { ReviewRequestWatch } from '#src/github-feed/services/review-request-watch/review-request-watch.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';

const databaseUrl = inject('databaseUrl');
const databaseName = 'dash_test_review_request_report';
const settle = { timeout: 15_000, interval: 100 };
const adaId = '00000000-0000-4000-8000-00000000000a';

class RecordingReviewRequestWatch implements ReviewRequestWatch {
  readonly heard: Parameters<ReviewRequestWatch['seen']>[0][] = [];
  failure: Error | null = null;

  async seen(props: Parameters<ReviewRequestWatch['seen']>[0]): Promise<void> {
    if (this.failure !== null) {
      throw this.failure;
    }
    this.heard.push(props);
  }
}

/** Far longer than the file runs, so a follow-up read stays waiting and never starts inside a later case. */
const readGapMs = 60 * 60_000;
const hookTimeoutMs = 60_000;

/** Has nothing due (set below), so the 15-minute schedule, which fires whenever the wall clock crosses a quarter hour, cannot add a finished read. */
const reconcile = new HeldReconcile();
reconcile.due = [];
const watch = new RecordingReviewRequestWatch();
const requests = new InMemorySyncRequestRepository();
const workflows = new GithubReconcileWorkflows({
  reconcile,
  syncRequests: new RecordedGithubSyncRequests({
    connections: new InMemoryConnectionRepository(),
    requests,
  }),
  reviewRequests: watch,
  minReadGapMs: readGapMs,
  announcement: new LiveGithubFeedAnnouncement({
    liveEvents: new InProcessLiveEvents(),
    workspaces: new InMemoryWorkspaces(),
  }),
});
let runtime: DbosWorkflowRuntime | undefined;
let finishedReads = 0;

class Reads {
  /** Reads the connection with the owner and ending given, and waits for the read workflow to end. */
  static async run(props: {
    connectionId: string;
    connectedBy: string | null;
    ending: 'synced' | 'skipped' | 'failed';
    /** Runs while the read is held. */
    during?: () => Promise<void>;
  }): Promise<void> {
    reconcile.connectedBy = props.connectedBy;
    reconcile.ending = props.ending;
    reconcile.reviewRequested = ['PR_1', 'PR_2'];
    await workflows.syncConnection({ connectionId: props.connectionId });
    await vi.waitFor(() => {
      expect(reconcile.synced).toContain(props.connectionId);
    }, settle);
    await props.during?.();
    reconcile.release();
    await vi.waitFor(async () => {
      const finished = await DBOS.listWorkflows({
        workflowName: 'githubReconcileConnection',
        status: 'SUCCESS',
      });
      expect(finished.length).toBe(finishedReads + 1);
    }, settle);
    finishedReads += 1;
  }

  /** Reads a connection with `fail` applied and a change requested during the read, then waits for the follow-up to enqueue another read. */
  static async failingThenFollowedUp(fail: () => void): Promise<void> {
    const connectionId = `acme-broken-${requests.requested.size}`;
    watch.heard.length = 0;
    const waitingBefore = (await Reads.waiting()).length;
    fail();
    try {
      await Reads.run({
        connectionId,
        connectedBy: adaId,
        ending: 'synced',
        during: () =>
          requests.request({ connectionId, requestedAt: new Date() }),
      });
    } finally {
      reconcile.reviewRequestedFailure = null;
      watch.failure = null;
    }

    await vi.waitFor(async () => {
      const reads = await DBOS.listWorkflows({
        workflowName: 'githubReconcileConnection',
        status: 'SUCCESS',
      });
      const followUps = await DBOS.listWorkflows({
        workflowName: 'githubReconcileFollowUp',
        status: 'SUCCESS',
      });
      expect(followUps).toHaveLength(reads.length);
      expect(await Reads.waiting()).toHaveLength(waitingBefore + 1);
    }, settle);
    expect(watch.heard).toEqual([]);
  }

  /** Reads waiting out the gap or queued. */
  static async waiting() {
    return DBOS.listWorkflows({
      workflowName: 'githubReconcileConnection',
      status: ['DELAYED', 'ENQUEUED'],
    });
  }
}

beforeAll(async () => {
  if (databaseUrl === null) {
    return;
  }
  const server = new pg.Client({ connectionString: databaseUrl });
  await server.connect();
  try {
    await server.query(
      `drop database if exists "${databaseName}" with (force)`,
    );
    await server.query(`create database "${databaseName}"`);
  } finally {
    await server.end();
  }
  const url = new URL(databaseUrl);
  url.pathname = `/${databaseName}`;
  workflows.registerWorkflows();
  runtime = new DbosWorkflowRuntime({
    databaseUrl: url.toString(),
    logLevel: 'error',
  });
  await runtime.launch();
  await workflows.activate();
}, hookTimeoutMs);

afterAll(async () => {
  reconcile.release();
  await runtime?.shutdown();
});

describe.skipIf(databaseUrl === null)(
  'GithubReconcileWorkflows review requests on DBOS',
  () => {
    it('tells the watch which pull requests the owner is asked to review once a read stores them', async () => {
      await Reads.run({
        connectionId: 'acme',
        connectedBy: adaId,
        ending: 'synced',
      });

      expect(watch.heard).toEqual([
        {
          userId: adaId,
          workspaceId: foundingWorkspaceId,
          connectionId: 'acme',
          pullRequestNodeIds: ['PR_1', 'PR_2'],
        },
      ]);
    }, 60_000);

    it.each(['failed', 'skipped'] as const)(
      'tells the watch nothing after a %s read',
      async (ending) => {
        watch.heard.length = 0;

        await Reads.run({
          connectionId: `acme-${ending}`,
          connectedBy: adaId,
          ending,
        });

        expect(watch.heard).toEqual([]);
      },
      60_000,
    );

    it('tells the watch nothing for a synced read of a connection nobody owns', async () => {
      watch.heard.length = 0;

      await Reads.run({
        connectionId: 'acme-unowned',
        connectedBy: null,
        ending: 'synced',
      });

      expect(watch.heard).toEqual([]);
    }, 60_000);

    it.each([
      {
        failing: 'the look-up of review requests',
        fail: () => {
          reconcile.reviewRequestedFailure = new Error('database is down');
        },
      },
      {
        failing: 'the watch',
        fail: () => {
          watch.failure = new Error('watch is broken');
        },
      },
    ])(
      'ends the read in success and still follows it up when $failing fails',
      async ({ fail }) => {
        await Reads.failingThenFollowedUp(fail);
      },
      60_000,
    );
  },
);
