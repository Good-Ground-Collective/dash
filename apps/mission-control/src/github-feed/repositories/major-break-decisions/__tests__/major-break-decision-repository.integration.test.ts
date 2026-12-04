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

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import {
  adaId,
  graceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import type { MajorBreakDecision } from '#src/github-feed/contracts/major-break-decision/major-break-decision.ts';
import { DrizzleMajorBreakDecisionRepository } from '#src/github-feed/repositories/major-break-decisions/major-break-decision-repository.ts';
import { majorBreakDecisionTable } from '#src/github-feed/repositories/major-break-decisions/major-break-decisions-table.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

const now = new Date('2026-12-04T12:00:00.000Z');
const day = 86_400_000;

const raised: MajorBreakDecision = {
  repository: 'acme/app',
  workflow: 'ci',
  branch: 'main',
  runNumber: 9,
  runUrl: 'https://github.com/acme/app/actions/runs/9',
  ranAt: new Date('2026-12-04T09:00:00.000Z'),
  outcome: 'raised',
  reason: 'rule',
  rule: { repository: 'acme-*', pattern: 'ci' },
};

const turnedAway: MajorBreakDecision = {
  ...raised,
  workflow: 'lint',
  outcome: 'not_raised',
  reason: 'no_rule',
  rule: null,
};

class Repositories {
  static current(): DrizzleMajorBreakDecisionRepository {
    return new DrizzleMajorBreakDecisionRepository({
      database: GithubRecordsDatabase.required(store).database,
    });
  }
}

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
  const orm = store.database.orm;
  await orm.delete(userTable).where(eq(userTable.id, graceId));
  await orm
    .insert(userTable)
    .values({ id: graceId, name: 'Grace', email: 'grace@example.com' });
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleMajorBreakDecisionRepository reading',
  () => {
    it('keeps what a read decided and gives it back newest first, with the rule that matched', async () => {
      const decisions = Repositories.current();
      await decisions.record({
        userId: adaId,
        connectionId: ownedId,
        decisions: [raised],
        decidedAt: new Date(now.getTime() - 60_000),
      });
      await decisions.record({
        userId: adaId,
        connectionId: ownedId,
        decisions: [turnedAway],
        decidedAt: now,
      });

      const listed = await decisions.since({
        userId: adaId,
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
    it('keeps a decision reached again as one row, moving when it was last decided forward and keeping when it was first', async () => {
      const decisions = Repositories.current();
      await decisions.record({
        userId: adaId,
        connectionId: ownedId,
        decisions: [raised],
        decidedAt: new Date(now.getTime() - 60_000),
      });

      await decisions.record({
        userId: adaId,
        connectionId: ownedId,
        decisions: [{ ...raised, rule: { repository: '*', pattern: 'ci' } }],
        decidedAt: now,
      });

      const listed = await decisions.since({
        userId: adaId,
        since: new Date(now.getTime() - day),
      });
      expect(listed).toHaveLength(1);
      expect(listed[0]).toMatchObject({
        firstDecidedAt: new Date(now.getTime() - 60_000),
        decidedAt: now,
        rule: { repository: '*', pattern: 'ci' },
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMajorBreakDecisionRepository another reading',
  () => {
    it('keeps a run decided differently as another row', async () => {
      const decisions = Repositories.current();
      await decisions.record({
        userId: adaId,
        connectionId: ownedId,
        decisions: [
          { ...raised, outcome: 'not_raised', reason: 'too_old', rule: null },
        ],
        decidedAt: now,
      });
      await decisions.record({
        userId: adaId,
        connectionId: ownedId,
        decisions: [raised],
        decidedAt: now,
      });

      expect(
        await decisions.since({
          userId: adaId,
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
      const decisions = Repositories.current();
      await decisions.record({
        userId: adaId,
        connectionId: ownedId,
        decisions: [raised],
        decidedAt: new Date(now.getTime() - 8 * day),
      });
      await decisions.record({
        userId: graceId,
        connectionId: guestId,
        decisions: [raised],
        decidedAt: new Date(now.getTime() - 8 * day),
      });

      await decisions.record({
        userId: adaId,
        connectionId: ownedId,
        decisions: [turnedAway],
        decidedAt: now,
      });

      const orm = GithubRecordsDatabase.required(store).database.orm;
      const rows = await orm.select().from(majorBreakDecisionTable);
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
      const decisions = Repositories.current();
      await decisions.record({
        userId: adaId,
        connectionId: ownedId,
        decisions: [raised],
        decidedAt: new Date(now.getTime() - 3 * day),
      });
      await decisions.record({
        userId: adaId,
        connectionId: ownedId,
        decisions: [turnedAway],
        decidedAt: now,
      });

      expect(
        await decisions.since({ userId: graceId, since: new Date(0) }),
      ).toEqual([]);
      expect(await decisions.firstDecidedAt({ userId: graceId })).toBeNull();
      expect(await decisions.firstDecidedAt({ userId: adaId })).toEqual(
        new Date(now.getTime() - 3 * day),
      );
      expect(
        await decisions.since({
          userId: adaId,
          since: new Date(now.getTime() - day),
        }),
      ).toHaveLength(1);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMajorBreakDecisionRepository deleting with a connection',
  () => {
    it('goes with the connection', async () => {
      const decisions = Repositories.current();
      await decisions.record({
        userId: adaId,
        connectionId: guestId,
        decisions: [raised],
        decidedAt: now,
      });

      await GithubRecordsDatabase.required(store)
        .database.orm.delete(connectionTable)
        .where(eq(connectionTable.id, guestId));

      expect(
        await decisions.since({ userId: adaId, since: new Date(0) }),
      ).toEqual([]);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMajorBreakDecisionRepository refusing',
  () => {
    it('refuses a decision whose reason contradicts its outcome', async () => {
      const decisions = Repositories.current();

      await expect(
        decisions.record({
          userId: adaId,
          connectionId: ownedId,
          decisions: [{ ...raised, outcome: 'not_raised' }],
          decidedAt: now,
        }),
      ).rejects.toThrow();
    });
  },
);
