import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';

import { DbosObjectiveRefreshFixture } from '#src/objectives/__tests__/support/dbos-objective-refresh-fixture.ts';

const databaseUrl = inject('databaseUrl');
const settle = { timeout: 15_000, interval: 100 };
const fixture = new DbosObjectiveRefreshFixture();

class Pause {
  static async pastTheDelay(): Promise<void> {
    await new Promise((resolve) => {
      setTimeout(resolve, (fixture.delaySeconds + 1.5) * 1000);
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    await fixture.launch({
      databaseUrl,
      database: 'dash_test_objective_refresh',
    });
  }
});

afterAll(async () => {
  await fixture.stop();
});

describe.skipIf(databaseUrl === null)('Objective refresh on DBOS', () => {
  it('reads the owning connection once after an issue closes, and tells open browsers', async () => {
    const { connectionId, installationId } = await fixture.owned();

    expect(
      await fixture.send({
        installationId,
        delivery: 'closed-1',
        event: 'issues',
        action: 'closed',
      }),
    ).toBe(202);
    await vi.waitFor(async () => {
      expect(await fixture.processed('closed-1')).toHaveLength(1);
    }, settle);
    expect(fixture.readsOf(connectionId)).toHaveLength(0);
    await vi.waitFor(() => {
      expect(fixture.readsOf(connectionId)).toHaveLength(1);
    }, settle);
    await Pause.pastTheDelay();

    expect(fixture.readsOf(connectionId)).toHaveLength(1);
    expect(fixture.announcedFor(connectionId)).toHaveLength(1);
  }, 30_000);
});

describe.skipIf(databaseUrl === null)(
  'Objective refresh bursts on DBOS',
  () => {
    it('reads a connection once for a burst of five changes', async () => {
      const { connectionId, installationId } = await fixture.owned();

      for (const [index, event] of [
        ['issues', 'closed'],
        ['issues', 'closed'],
        ['sub_issues', 'sub_issue_added'],
        ['issues', 'edited'],
        ['sub_issues', 'parent_issue_added'],
      ].entries()) {
        await fixture.send({
          installationId,
          delivery: `burst-${index}`,
          event: event[0] ?? '',
          action: event[1] ?? '',
        });
      }
      await vi.waitFor(async () => {
        for (let index = 0; index < 5; index += 1) {
          expect(await fixture.processed(`burst-${index}`)).toHaveLength(1);
        }
      }, settle);
      await vi.waitFor(() => {
        expect(fixture.readsOf(connectionId)).toHaveLength(1);
      }, settle);
      await Pause.pastTheDelay();

      expect(fixture.readsOf(connectionId)).toHaveLength(1);
    }, 30_000);
  },
);

describe.skipIf(databaseUrl === null)(
  'Objective refresh throttle on DBOS',
  () => {
    it('starts at most one refresh each delay while changes keep arriving', async () => {
      const { connectionId, installationId } = await fixture.owned();
      const gapMs = 300;
      const changes = 20;
      const readsDuringStream: number[] = [];

      for (let index = 0; index < changes; index += 1) {
        await fixture.send({
          installationId,
          delivery: `steady-${index}`,
          event: 'issues',
          action: 'edited',
        });
        readsDuringStream.push(fixture.readsOf(connectionId).length);
        await new Promise((resolve) => {
          setTimeout(resolve, gapMs);
        });
      }
      await Pause.pastTheDelay();

      const streamSeconds = (changes * gapMs) / 1000;
      expect(readsDuringStream.at(-1)).toBeGreaterThanOrEqual(1);
      expect(fixture.readsOf(connectionId).length).toBeLessThanOrEqual(
        Math.ceil(streamSeconds / fixture.delaySeconds) + 1,
      );
      expect(fixture.reconcile.maxConcurrent).toBe(1);
    }, 30_000);
  },
);

describe.skipIf(databaseUrl === null)('Objective refresh scope on DBOS', () => {
  it('does not read a connection that feeds no objectives', async () => {
    const { connectionId, installationId } = await fixture.owned({
      feedsObjectives: false,
    });

    await fixture.send({
      installationId,
      delivery: 'unrelated-1',
      event: 'issues',
      action: 'closed',
    });
    await vi.waitFor(async () => {
      expect(await fixture.processed('unrelated-1')).toHaveLength(1);
    }, settle);
    await Pause.pastTheDelay();

    expect(fixture.readsOf(connectionId)).toHaveLength(0);
    expect(fixture.announcedFor(connectionId)).toHaveLength(0);
  }, 30_000);
});

describe.skipIf(databaseUrl === null)(
  'Objective refresh during a running read on DBOS',
  () => {
    it('reads once more after the running read, never at the same time', async () => {
      const { connectionId, installationId } = await fixture.owned();
      fixture.reconcile.hold();

      await fixture.send({
        installationId,
        delivery: 'first-1',
        event: 'issues',
        action: 'edited',
      });
      await vi.waitFor(() => {
        expect(fixture.readsOf(connectionId)).toHaveLength(1);
      }, settle);

      await fixture.send({
        installationId,
        delivery: 'during-1',
        event: 'issues',
        action: 'closed',
      });
      await vi.waitFor(async () => {
        expect(await fixture.processed('during-1')).toHaveLength(1);
      }, settle);
      await Pause.pastTheDelay();
      expect(fixture.readsOf(connectionId)).toHaveLength(1);

      fixture.reconcile.release();
      await vi.waitFor(() => {
        expect(fixture.readsOf(connectionId)).toHaveLength(2);
      }, settle);
      await Pause.pastTheDelay();

      expect(fixture.readsOf(connectionId)).toHaveLength(2);
      expect(fixture.reconcile.maxConcurrent).toBe(1);
    }, 45_000);
  },
);
