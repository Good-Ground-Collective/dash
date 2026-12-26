import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { BriefingRuns } from '#src/briefing/__tests__/support/briefing-runs.ts';
import { BriefingsDatabase } from '#src/briefing/__tests__/support/briefings-database.ts';
import {
  adaId,
  otherWorkspaceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: BriefingsDatabase | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await BriefingsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_briefing_workspace_reads',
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
  'DrizzleBriefingRepository across workspaces',
  () => {
    it('keeps a person’s runs in one workspace out of the other', async () => {
      const { briefings } = BriefingsDatabase.required(store);
      const here = await briefings.record(
        BriefingRuns.succeeded({ startedAt: new Date('2026-11-26T08:00:00Z') }),
      );
      const there = await briefings.record(
        BriefingRuns.failed({
          workspaceId: otherWorkspaceId,
          startedAt: new Date('2026-11-26T09:00:00Z'),
        }),
      );
      const owner = { userId: adaId, workspaceId: foundingWorkspaceId };
      const away = { userId: adaId, workspaceId: otherWorkspaceId };

      await expect(briefings.history({ ...owner, limit: 10 })).resolves.toEqual(
        [here],
      );
      await expect(briefings.latestRun(owner)).resolves.toEqual(here);
      await expect(briefings.latestRun(away)).resolves.toEqual(there);
      await expect(briefings.latestSucceeded(away)).resolves.toBeNull();
      await expect(
        briefings.spentSince({ since: new Date('2026-11-26T00:00:00Z') }),
      ).resolves.toBe(500_000);
    });

    it('deletes runs started strictly before the cutoff and keeps one exactly at it', async () => {
      const { briefings } = BriefingsDatabase.required(store);
      for (const hour of ['06', '08', '10']) {
        await briefings.record(
          BriefingRuns.succeeded({
            startedAt: new Date(`2026-11-26T${hour}:00:00Z`),
          }),
        );
      }

      await expect(
        briefings.deleteStartedBefore({
          cutoff: new Date('2026-11-26T08:00:00Z'),
        }),
      ).resolves.toBe(1);

      const left = await briefings.history({
        userId: adaId,
        workspaceId: foundingWorkspaceId,
        limit: 10,
      });
      expect(left.map(({ startedAt }) => startedAt)).toEqual([
        '2026-11-26T10:00:00.000Z',
        '2026-11-26T08:00:00.000Z',
      ]);
    });
  },
);
