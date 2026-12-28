import { eq } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  adaId,
  graceId,
  graceWorkspaceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import {
  asAda,
  raised,
  MajorBreakDecisionFixtures,
  turnedAway,
} from '#src/github-feed/repositories/major-break-decisions/__tests__/support/major-break-decision-fixtures.ts';
import { majorBreakDecisionTable } from '#src/github-feed/repositories/major-break-decisions/major-break-decisions-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

const now = new Date('2026-12-04T12:00:00.000Z');
const day = 86_400_000;

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_major_break_decisions',
    });
  }
});

beforeEach(async () => {
  if (store === undefined) {
    return;
  }
  await store.reset();
  await store.addGrace();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleMajorBreakDecisionRepository reading',
  () => {
    it('keeps what a read decided and gives it back newest first, with the rule that matched', async () => {
      const decisions = MajorBreakDecisionFixtures.current(store);
      await MajorBreakDecisionFixtures.adaRecord(
        store,
        [raised],
        new Date(now.getTime() - 60_000),
      );
      await MajorBreakDecisionFixtures.adaRecord(store, [turnedAway], now);

      const listed = await decisions.since({
        ...asAda,
        since: new Date(now.getTime() - 7 * day),
      });

      expect(listed).toMatchObject([
        { workflow: 'lint', outcome: 'not_raised', reason: 'no_rule' },
        {
          workflow: 'ci',
          outcome: 'raised',
          reason: 'rule',
          rule: { repository: 'acme-*', pattern: 'ci' },
        },
      ]);
      expect(listed[0]?.rule).toBeNull();
      expect(listed[1]?.ranAt).toEqual(raised.ranAt);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMajorBreakDecisionRepository re-deciding',
  () => {
    it('keeps a decision reached again as one row, moving when it was last decided forward and keeping when it was first and the rule it first matched', async () => {
      const decisions = MajorBreakDecisionFixtures.current(store);
      await MajorBreakDecisionFixtures.adaRecord(
        store,
        [raised],
        new Date(now.getTime() - 60_000),
      );

      await MajorBreakDecisionFixtures.adaRecord(
        store,
        [{ ...raised, rule: { repository: '*', pattern: 'ci' } }],
        now,
      );

      const listed = await decisions.since({
        ...asAda,
        since: new Date(now.getTime() - day),
      });
      expect(listed).toHaveLength(1);
      expect(listed[0]).toMatchObject({
        firstDecidedAt: new Date(now.getTime() - 60_000),
        decidedAt: now,
        rule: { repository: 'acme-*', pattern: 'ci' },
      });
    });

    it('keeps a run decided differently as another row', async () => {
      const decisions = MajorBreakDecisionFixtures.current(store);
      await MajorBreakDecisionFixtures.adaRecord(
        store,
        [{ ...raised, outcome: 'not_raised', reason: 'too_old', rule: null }],
        now,
      );
      await MajorBreakDecisionFixtures.adaRecord(store, [raised], now);

      expect(
        await decisions.since({
          ...asAda,
          since: new Date(now.getTime() - day),
        }),
      ).toHaveLength(2);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMajorBreakDecisionRepository pruning',
  () => {
    it('deletes the person’s decisions last reached more than 7 days before a write, and no one else’s', async () => {
      const decisions = MajorBreakDecisionFixtures.current(store);
      await MajorBreakDecisionFixtures.adaRecord(
        store,
        [raised],
        new Date(now.getTime() - 8 * day),
      );
      await decisions.record({
        workspaceId: foundingWorkspaceId,
        userId: graceId,
        connectionId: guestId,
        decisions: [raised],
        decidedAt: new Date(now.getTime() - 8 * day),
      });

      await MajorBreakDecisionFixtures.adaRecord(store, [turnedAway], now);

      const system = GithubRecordsDatabase.required(store).database.system;
      const rows = await system.select().from(majorBreakDecisionTable);
      expect(
        rows.map(({ userId, workflow }) => `${userId}:${workflow}`).toSorted(),
      ).toEqual([`${adaId}:lint`, `${graceId}:ci`].toSorted());
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMajorBreakDecisionRepository windows',
  () => {
    it('answers only the person’s decisions inside the window, and when the oldest kept one was first reached', async () => {
      const decisions = MajorBreakDecisionFixtures.current(store);
      await MajorBreakDecisionFixtures.adaRecord(
        store,
        [raised],
        new Date(now.getTime() - 3 * day),
      );
      await MajorBreakDecisionFixtures.adaRecord(store, [turnedAway], now);

      expect(
        await decisions.since({
          workspaceId: foundingWorkspaceId,
          userId: graceId,
          since: new Date(0),
        }),
      ).toEqual([]);
      expect(
        await decisions.firstDecidedAt({
          workspaceId: foundingWorkspaceId,
          userId: graceId,
        }),
      ).toBeNull();
      expect(await decisions.firstDecidedAt(asAda)).toEqual(
        new Date(now.getTime() - 3 * day),
      );
      expect(
        await decisions.since({
          ...asAda,
          since: new Date(now.getTime() - day),
        }),
      ).toHaveLength(1);
    });

    it('still deletes decisions last reached more than 7 days before it, so none is reported from before the window', async () => {
      const decisions = MajorBreakDecisionFixtures.current(store);
      await MajorBreakDecisionFixtures.adaRecord(store, [raised], now);
      const later = new Date(now.getTime() + 8 * day);

      await MajorBreakDecisionFixtures.adaRecord(store, [], later);

      expect(
        await decisions.since({
          ...asAda,
          since: new Date(later.getTime() - 7 * day),
        }),
      ).toEqual([]);
      expect(await decisions.firstDecidedAt(asAda)).toBeNull();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMajorBreakDecisionRepository windowing on when a decision was first reached',
  () => {
    it('leaves out a decision first reached before the window even though every read since refreshed it, and returns the rest newest first', async () => {
      const decisions = MajorBreakDecisionFixtures.current(store);
      await MajorBreakDecisionFixtures.adaRecord(
        store,
        [raised],
        new Date(now.getTime() - 6 * day),
      );
      await MajorBreakDecisionFixtures.adaRecord(
        store,
        [turnedAway],
        new Date(now.getTime() - 2 * day),
      );
      await MajorBreakDecisionFixtures.adaRecord(
        store,
        [
          raised,
          turnedAway,
          { ...turnedAway, workflow: 'docs', runNumber: 10 },
        ],
        now,
      );
      const since = new Date(now.getTime() - 3 * day);

      const listed = await decisions.since({ ...asAda, since });

      expect(listed.map(({ workflow }) => workflow)).toEqual(['docs', 'lint']);
      for (const decision of listed) {
        expect(decision.firstDecidedAt.getTime()).toBeGreaterThanOrEqual(
          since.getTime(),
        );
      }
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMajorBreakDecisionRepository deleting with a connection',
  () => {
    it('goes with the connection', async () => {
      const decisions = MajorBreakDecisionFixtures.current(store);
      await decisions.record({
        ...asAda,
        connectionId: guestId,
        decisions: [raised],
        decidedAt: now,
      });

      await GithubRecordsDatabase.required(store)
        .database.system.delete(connectionTable)
        .where(eq(connectionTable.id, guestId));

      expect(await decisions.since({ ...asAda, since: new Date(0) })).toEqual(
        [],
      );
    });

    it('refuses a decision whose reason contradicts its outcome', async () => {
      const decisions = MajorBreakDecisionFixtures.current(store);

      await expect(
        decisions.record({
          ...asAda,
          connectionId: ownedId,
          decisions: [{ ...raised, outcome: 'not_raised' }],
          decidedAt: now,
        }),
      ).rejects.toThrow();
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMajorBreakDecisionRepository across workspaces',
  () => {
    it('answers only the decisions reached through the workspace’s connections, whoever made them', async () => {
      const database = GithubRecordsDatabase.required(store);
      const colleagues = await database.addGracesConnection();
      const elsewhere = await database.addGracesConnection({ elsewhere: true });
      const decisions = MajorBreakDecisionFixtures.current(store);
      const other = { userId: adaId, workspaceId: graceWorkspaceId };
      await decisions.record({
        ...other,
        connectionId: elsewhere,
        decisions: [raised],
        decidedAt: new Date(now.getTime() - 2 * day),
      });
      await decisions.record({
        ...asAda,
        connectionId: colleagues,
        decisions: [turnedAway],
        decidedAt: new Date(now.getTime() - day),
      });
      expect(
        await decisions.since({ ...asAda, since: new Date(0) }),
      ).toMatchObject([{ connectionId: colleagues, workflow: 'lint' }]);
      expect(
        await decisions.since({ ...other, since: new Date(0) }),
      ).toMatchObject([{ connectionId: elsewhere, workflow: 'ci' }]);
      expect(await decisions.firstDecidedAt(asAda)).toEqual(
        new Date(now.getTime() - day),
      );
      expect(await decisions.firstDecidedAt(other)).toEqual(
        new Date(now.getTime() - 2 * day),
      );
    });
  },
);
