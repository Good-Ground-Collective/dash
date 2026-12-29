import { DBOS, DBOSClient } from '@dbos-inc/dbos-sdk';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';

import { BriefingRuns } from '#src/briefing/__tests__/support/briefing-runs.ts';
import {
  BriefingWorkflowsFixture,
  settle,
} from '#src/briefing/__tests__/support/briefing-workflows-fixture.ts';
import {
  adaId,
  graceId,
  otherWorkspaceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const fixture = new BriefingWorkflowsFixture();
const { briefings, writer, workflows } = fixture;

/** Runs put on the queue from outside this process, with the input given to them. */
class QueuedRuns {
  static async queue(...input: string[]): Promise<string> {
    const client = await DBOSClient.create({
      systemDatabaseUrl: fixture.databaseUrl,
    });
    try {
      const handle = await client.enqueue(
        { queueName: 'briefing', workflowName: 'briefingGenerate' },
        ...input,
      );
      return handle.workflowID;
    } finally {
      await client.destroy();
    }
  }
}

class Schedule {
  /** Fires the hourly tick and waits for it and every run it queued. */
  static async fired(): Promise<void> {
    const tick = await DBOS.triggerSchedule('briefing-hourly');
    await tick.getResult();
    await fixture.untilSettled();
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    await fixture.launch({
      databaseUrl,
      database: 'dash_test_briefing_workspace_runs',
    });
  }
});

beforeEach(() => {
  fixture.begin();
});

afterEach(async () => {
  vi.restoreAllMocks();
  fixture.end();
  if (databaseUrl !== null) {
    await fixture.untilSettled();
  }
});

afterAll(async () => {
  await fixture.stop();
});

describe.skipIf(databaseUrl === null)(
  'DbosBriefingWorkflows schedule across workspaces',
  () => {
    beforeEach(() => {
      fixture.join(adaId, otherWorkspaceId);
      fixture.people.zones = {
        [adaId]: BriefingWorkflowsFixture.zoneWhereItIsNow(12),
      };
    });

    it('queues a run in each of the person’s workspaces, the older first', async () => {
      await DBOS.triggerSchedule('briefing-hourly');

      await vi.waitFor(() => {
        expect(briefings.briefings).toHaveLength(2);
      }, settle);
      expect(
        briefings.briefings.map(({ userId, workspaceId }) => ({
          userId,
          workspaceId,
        })),
      ).toEqual([
        { userId: adaId, workspaceId: foundingWorkspaceId },
        { userId: adaId, workspaceId: otherWorkspaceId },
      ]);
      expect(fixture.snapshot.workspaceIds).toEqual([
        foundingWorkspaceId,
        otherWorkspaceId,
      ]);
    }, 30_000);

    it('skips only the workspace that has reached its own budget', async () => {
      await briefings.record(
        BriefingRuns.succeeded({
          userId: graceId,
          startedAt: new Date(),
          costMicroUsd: 1_000_000,
        }),
      );

      await DBOS.triggerSchedule('briefing-hourly');

      await vi.waitFor(() => {
        expect(briefings.briefings).toHaveLength(3);
      }, settle);
      expect(
        briefings.briefings.slice(1).map(({ workspaceId, run }) => ({
          workspaceId,
          status: run.status,
        })),
      ).toEqual([
        { workspaceId: foundingWorkspaceId, status: 'skipped_over_budget' },
        { workspaceId: otherWorkspaceId, status: 'succeeded' },
      ]);
    }, 30_000);
  },
);

describe.skipIf(databaseUrl === null)(
  'DbosBriefingWorkflows hours of each workspace',
  () => {
    beforeEach(() => {
      fixture.join(adaId, otherWorkspaceId);
      fixture.people.zones = {
        [adaId]: BriefingWorkflowsFixture.zoneWhereItIsNow(12),
      };
    });

    it('briefs each workspace at its own hours and at no other’s', async () => {
      await fixture.choose(foundingWorkspaceId, { briefingHours: [12] });
      await fixture.choose(otherWorkspaceId, { briefingHours: [13] });

      await Schedule.fired();

      expect(briefings.briefings.map(({ workspaceId }) => workspaceId)).toEqual(
        [foundingWorkspaceId],
      );

      fixture.people.zones = {
        [adaId]: BriefingWorkflowsFixture.zoneWhereItIsNow(13),
      };
      await Schedule.fired();

      expect(briefings.briefings.map(({ workspaceId }) => workspaceId)).toEqual(
        [foundingWorkspaceId, otherWorkspaceId],
      );
    }, 30_000);
  },
);

describe.skipIf(databaseUrl === null)(
  'DbosBriefingWorkflows workspace budgets',
  () => {
    const away = { userId: adaId, workspaceId: otherWorkspaceId };

    beforeEach(() => {
      fixture.join(adaId, otherWorkspaceId);
    });

    it('applies a changed cap to the next run', async () => {
      await fixture.choose(otherWorkspaceId, {
        briefingMonthlyBudgetMicroUsd: 0,
      });
      await workflows.regenerate({ ...away, trigger: 'manual' });
      await fixture.untilSettled();

      await fixture.choose(otherWorkspaceId, {
        briefingMonthlyBudgetMicroUsd: 2_000_000,
      });
      await workflows.regenerate({ ...away, trigger: 'manual' });
      await fixture.untilSettled();

      expect(briefings.briefings.map(({ run }) => run.status)).toEqual([
        'skipped_over_budget',
        'succeeded',
      ]);
    }, 30_000);

    it('runs a run queued from outside this process against its workspace’s budget', async () => {
      await fixture.choose(otherWorkspaceId, {
        briefingMonthlyBudgetMicroUsd: 0,
      });

      const runIds = [
        await QueuedRuns.queue(adaId, otherWorkspaceId, 'scheduled'),
        await QueuedRuns.queue(adaId, foundingWorkspaceId, 'scheduled'),
      ];

      await vi.waitFor(async () => {
        await expect(fixture.statusesOf(runIds)).resolves.toEqual([
          'SUCCESS',
          'SUCCESS',
        ]);
      }, settle);
      expect(
        briefings.briefings.map(({ workspaceId, run }) => ({
          workspaceId,
          status: run.status,
        })),
      ).toEqual([
        { workspaceId: otherWorkspaceId, status: 'skipped_over_budget' },
        { workspaceId: foundingWorkspaceId, status: 'succeeded' },
      ]);
    }, 30_000);
  },
);

describe.skipIf(databaseUrl === null)(
  'DbosBriefingWorkflows in two workspaces',
  () => {
    it('gives a request in each workspace its own run, which reads and saves there', async () => {
      fixture.join(adaId, otherWorkspaceId);
      writer.held = true;

      const here = await workflows.regenerate({
        userId: adaId,
        workspaceId: foundingWorkspaceId,
        trigger: 'manual',
      });
      const there = await workflows.regenerate({
        userId: adaId,
        workspaceId: otherWorkspaceId,
        trigger: 'manual',
      });

      expect(there.runId).not.toBe(here.runId);
      await expect(
        workflows.running({
          userId: adaId,
          workspaceId: foundingWorkspaceId,
        }),
      ).resolves.toMatchObject({ runId: here.runId });
      await expect(
        workflows.running({ userId: adaId, workspaceId: otherWorkspaceId }),
      ).resolves.toMatchObject({ runId: there.runId });

      writer.release();
      await vi.waitFor(() => {
        expect(briefings.briefings).toHaveLength(2);
      }, settle);
      expect(fixture.snapshot.workspaceIds).toEqual([
        foundingWorkspaceId,
        otherWorkspaceId,
      ]);
      expect(briefings.briefings.map(({ workspaceId }) => workspaceId)).toEqual(
        [foundingWorkspaceId, otherWorkspaceId],
      );
    }, 30_000);
  },
);

describe.skipIf(databaseUrl === null)(
  'DbosBriefingWorkflows runs that end without a briefing',
  () => {
    it('reads, writes, saves and publishes nothing for a person who isn’t a member of the workspace', async () => {
      const { runId } = await workflows.regenerate({
        userId: adaId,
        workspaceId: otherWorkspaceId,
        trigger: 'manual',
      });

      await fixture.untilSettled();

      await expect(fixture.statusesOf([runId])).resolves.toEqual(['SUCCESS']);
      expect(fixture.snapshot.workspaceIds).toEqual([]);
      expect(writer.calls).toBe(0);
      expect(briefings.briefings).toEqual([]);
      expect(fixture.events).toEqual([]);
    }, 30_000);

    it('ends a queued run that names no workspace, and logs its id but not whose it is', async () => {
      const warn = vi.spyOn(DBOS.logger, 'warn').mockReturnValue(undefined);
      const runId = await QueuedRuns.queue(adaId, 'manual');

      await vi.waitFor(async () => {
        await expect(fixture.statusesOf([runId])).resolves.toEqual(['SUCCESS']);
      }, settle);
      const logged = warn.mock.calls.filter(([entry]) =>
        String(entry).includes(runId),
      );
      expect(logged).toHaveLength(1);
      expect(String(logged[0]?.[0])).not.toContain(adaId);
      expect(writer.calls).toBe(0);
      expect(briefings.briefings).toEqual([]);
      expect(fixture.events).toEqual([]);
    }, 30_000);
  },
);
