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
  JiraDueDatabase,
  jiraPeople,
  jiraSites,
} from '#src/jira-due/__tests__/support/jira-due-database.ts';

const databaseUrl = inject('databaseUrl');
let store: JiraDueDatabase | undefined;

const earlier = new Date('2026-11-30T09:00:00.000Z');
const later = new Date('2026-11-30T09:15:00.000Z');

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await JiraDueDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_jira_due_target_repository',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
  await store?.addSite({
    id: jiraSites.adaExample,
    connectedBy: jiraPeople.ada,
  });
  await store?.addSite({
    id: jiraSites.graceExample,
    connectedBy: jiraPeople.grace,
  });
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)('DrizzleJiraDueTargetRepository', () => {
  it('lists each Jira site with the person who connected it, never tried first', async () => {
    const { targets } = JiraDueDatabase.required(store);
    await targets.recordSuccess({
      connectionId: jiraSites.adaExample,
      attemptedAt: earlier,
      truncated: false,
    });

    const listed = await targets.targets({ limit: 10 });

    expect(listed).toEqual([
      {
        connectionId: jiraSites.graceExample,
        connectedBy: jiraPeople.grace,
        lastAttemptedAt: null,
        rateLimitedUntil: null,
      },
      {
        connectionId: jiraSites.adaExample,
        connectedBy: jiraPeople.ada,
        lastAttemptedAt: earlier,
        rateLimitedUntil: null,
      },
    ]);
  });

  it('caps the list and can name one connection', async () => {
    const { targets } = JiraDueDatabase.required(store);

    expect(await targets.targets({ limit: 1 })).toHaveLength(1);
    expect(
      await targets.targets({ connectionId: jiraSites.adaExample, limit: 10 }),
    ).toMatchObject([{ connectionId: jiraSites.adaExample }]);
  });

  it('leaves out connections that are not Jira sites with credentials', async () => {
    const { targets, database } = JiraDueDatabase.required(store);
    const bareId = '00000000-0000-4000-8000-0000000000d1';
    await database.orm.insert(connectionTable).values({
      id: bareId,
      provider: 'jira',
      kind: 'guest',
      accountExternalId: 'bare',
      accountLogin: 'Bare',
      accountKind: 'user',
      accountUrl: 'https://bare.atlassian.net',
      connectedBy: jiraPeople.ada,
    });

    const listed = await targets.targets({ limit: 10 });

    expect(listed.map(({ connectionId }) => connectionId)).not.toContain(
      bareId,
    );
    expect(listed).toHaveLength(2);
  });
});

describe.skipIf(databaseUrl === null)(
  'DrizzleJiraDueTargetRepository records',
  () => {
    it('pauses a connection until Jira’s budget is back, and lifts the pause after a good read', async () => {
      const { targets } = JiraDueDatabase.required(store);
      const resetAt = new Date('2026-11-30T10:00:00.000Z');

      await targets.recordFailure({
        connectionId: jiraSites.adaExample,
        attemptedAt: earlier,
        error: 'Rate limited',
        rateLimitedUntil: resetAt,
      });
      const [paused] = await targets.targets({
        connectionId: jiraSites.adaExample,
        limit: 1,
      });
      await targets.recordSuccess({
        connectionId: jiraSites.adaExample,
        attemptedAt: later,
        truncated: true,
      });
      const [lifted] = await targets.targets({
        connectionId: jiraSites.adaExample,
        limit: 1,
      });

      expect(paused).toMatchObject({
        lastAttemptedAt: earlier,
        rateLimitedUntil: resetAt,
      });
      expect(lifted).toMatchObject({
        lastAttemptedAt: later,
        rateLimitedUntil: null,
      });
    });

    it('forgets a connection’s record with the connection', async () => {
      const { targets, database } = JiraDueDatabase.required(store);
      await targets.recordSuccess({
        connectionId: jiraSites.adaExample,
        attemptedAt: earlier,
        truncated: false,
      });

      await database.orm.delete(connectionTable);

      expect(await targets.targets({ limit: 10 })).toEqual([]);
    });
  },
);
