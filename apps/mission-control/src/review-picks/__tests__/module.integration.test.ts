import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import type { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';
import { ReviewPickRuntime } from '#src/review-picks/__tests__/support/review-pick-runtime.ts';
import { FixedWorkspaceTimeZones } from '#src/spend/__tests__/support/fixed-workspace-time-zones.ts';
import { ReviewPicksModule } from '#src/review-picks/module.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { InMemoryWorkspaceSettingsRepository } from '#src/workspaces/__tests__/support/settings/in-memory-workspace-settings-repository.ts';
import { DepartableMembers } from '#src/workspaces/__tests__/support/departable-members.ts';

const databaseUrl = inject('databaseUrl');
const adaId = '00000000-0000-4000-8000-00000000000a';

const liveEvents = new InProcessLiveEvents();
const heard = ReviewPickRuntime.readyEvents(liveEvents);
const module = ReviewPicksModule.on({
  database: new PostgresDatabase({
    url: 'postgres://dash:dash@127.0.0.1:1/dash',
  }),
  config: { reviewPicks: null },
  liveEvents,
  identity: { session: async () => null },
  workspaces: new DepartableMembers(),
  workspaceTimeZones: new FixedWorkspaceTimeZones({}),
  workspaceSettings: InMemoryWorkspaceSettingsRepository.settings(),
  feed: {
    pullDiffs: { read: () => Promise.reject(new Error('Not read')) },
    watchReviewRequests: () => undefined,
  },
});
let runtime: DbosWorkflowRuntime | undefined;

beforeAll(async () => {
  if (databaseUrl === null) {
    return;
  }
  runtime = await ReviewPickRuntime.launch({
    serverUrl: databaseUrl,
    name: 'dash_test_review_picks_module',
    workflows: module,
  });
});

afterAll(async () => {
  await runtime?.shutdown();
});

describe.skipIf(databaseUrl === null)(
  'ReviewPicksModule without settings on DBOS',
  () => {
    it('ends a rerun as not configured and says so, without a crash', async () => {
      await module.workflows.rerun({
        userId: adaId,
        workspaceId: foundingWorkspaceId,
        nodeId: 'PR_unset',
        headSha: 'abc123',
      });
      await ReviewPickRuntime.settled('PR_unset');

      expect(heard).toEqual([
        {
          type: 'review-picks.ready',
          audience: {
            kind: 'person',
            userId: adaId,
            workspaceId: foundingWorkspaceId,
          },
          data: { pullRequestNodeId: 'PR_unset', outcome: 'not_configured' },
        },
      ]);
      const [run] = await ReviewPickRuntime.runsOf('PR_unset');
      expect(run?.status).toBe('SUCCESS');
    }, 30_000);
  },
);
