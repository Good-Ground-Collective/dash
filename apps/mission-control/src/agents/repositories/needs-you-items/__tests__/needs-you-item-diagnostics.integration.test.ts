import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { RetiredWorkspaceItems } from '#src/agents/repositories/needs-you-items/__tests__/support/workspaces/retired-workspace-items.ts';
import {
  otherWorkspaceId,
  reportingBenchId,
  TwoWorkspaceItems,
  viewedWorkspaces,
} from '#src/agents/repositories/needs-you-items/__tests__/support/workspaces/two-workspace-items.ts';
import { adaId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const epoch = new Date(0);

/** How many items of the retired kinds each workspace holds, so that a count taken across both matches neither. */
const retiredIn = new Map([
  [foundingWorkspaceId, { lostAgents: 1, jiraDue: 2 }],
  [otherWorkspaceId, { lostAgents: 2, jiraDue: 3 }],
]);

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;
let items: TwoWorkspaceItems;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_needs_you_item_diagnostics_workspaces',
    });
    items = new TwoWorkspaceItems({ store });
  }
});

beforeEach(async () => {
  if (store === undefined) return;
  await items.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null).each(viewedWorkspaces)(
  'Needs you diagnostics counts read from $here',
  ({ viewing }) => {
    it('counts only its own agent questions and retired items for diagnostics', async () => {
      const { database, needsYou } = GithubRecordsDatabase.required(store);
      for (const [workspaceId, counts] of retiredIn) {
        await RetiredWorkspaceItems.seed({
          database,
          workspaceId,
          counts,
          ownerUserId: adaId,
          reportedBy: reportingBenchId,
          majorBreakId: items.in(workspaceId).majorBreak,
        });
      }

      const questions = await needsYou.agentQuestionsSince({
        workspaceId: viewing,
        since: epoch,
      });
      const retired = await needsYou.retiredSince({
        userId: adaId,
        workspaceId: viewing,
        since: epoch,
      });

      expect(questions).toHaveLength(1);
      expect(retired).toEqual(retiredIn.get(viewing));
    });
  },
);
