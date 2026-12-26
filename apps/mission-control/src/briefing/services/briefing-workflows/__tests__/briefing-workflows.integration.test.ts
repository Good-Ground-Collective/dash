import { DBOS } from '@dbos-inc/dbos-sdk';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { BriefingWorkflowsFixture } from '#src/briefing/__tests__/support/briefing-workflows-fixture.ts';
import { adaId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';

const databaseUrl = inject('databaseUrl');
const fixture = new BriefingWorkflowsFixture();
const { briefings, writer, workflows } = fixture;

beforeAll(async () => {
  if (databaseUrl !== null) {
    await fixture.launch({
      databaseUrl,
      database: 'dash_test_briefing_workflows_restart',
    });
  }
});

beforeEach(() => {
  fixture.begin();
});

afterEach(async () => {
  fixture.end();
  if (databaseUrl !== null) {
    await fixture.untilSettled();
  }
});

afterAll(async () => {
  await fixture.stop();
});

describe.skipIf(databaseUrl === null)(
  'DbosBriefingWorkflows restarted without a configured writer',
  () => {
    afterEach(async () => {
      await workflows.activate();
    });

    it('cancels every run still waiting on the queue and fails none', async () => {
      const runIds = await fixture.queueBehindHeldRun();
      const off = fixture.registeredWithoutWriter();

      await off.activate();
      writer.release();

      await fixture.untilSettled();
      await expect(fixture.statusesOf(runIds)).resolves.toEqual([
        'CANCELLED',
        'CANCELLED',
      ]);
    }, 30_000);

    it('ends a run dequeued before activation with no briefing, no writer call and no error', async () => {
      const [, ...queuedIds] = await fixture.queueBehindHeldRun();

      await fixture.releaseHeldRunWithoutWriter();

      await expect(fixture.statusesOf(queuedIds)).resolves.toEqual(['SUCCESS']);
      expect(briefings.briefings.map(({ userId }) => userId)).toEqual([adaId]);
      expect(writer.calls).toBe(1);
    }, 30_000);

    it('deletes the leftover hourly schedule and resolves', async () => {
      const off = fixture.registeredWithoutWriter();
      await expect(DBOS.getSchedule('briefing-hourly')).resolves.not.toBeNull();

      await expect(off.activate()).resolves.toBeUndefined();

      await expect(DBOS.getSchedule('briefing-hourly')).resolves.toBeNull();
    }, 30_000);

    it('resolves and creates no schedule when there is nothing to remove', async () => {
      const off = fixture.registeredWithoutWriter();
      await off.activate();

      await expect(off.activate()).resolves.toBeUndefined();

      await expect(DBOS.getSchedule('briefing-hourly')).resolves.toBeNull();
    }, 30_000);
  },
);
