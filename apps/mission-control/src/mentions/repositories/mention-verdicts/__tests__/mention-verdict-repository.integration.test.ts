import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { mentionPeople } from '#src/mentions/__tests__/support/mentions-database.ts';
import {
  decidedAt,
  VerdictsDatabase,
} from '#src/mentions/repositories/mention-verdicts/__tests__/support/verdicts-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let opened: VerdictsDatabase | undefined;

const ada = {
  userId: mentionPeople.ada,
  workspaceId: foundingWorkspaceId,
} as const;
const grace = {
  userId: mentionPeople.grace,
  workspaceId: foundingWorkspaceId,
} as const;

beforeAll(async () => {
  if (databaseUrl !== null) {
    opened = await VerdictsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_mention_verdict_workspaces',
    });
  }
});

beforeEach(async () => {
  await opened?.reset();
});

afterAll(async () => {
  await opened?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionVerdictRepository workspaces',
  () => {
    it('neither lists nor overrides a mention of another workspace', async () => {
      const database = VerdictsDatabase.required(opened);
      const { verdicts } = database;
      const held = await database.judged({
        externalId: 'example.atlassian.net/comment/1',
        decidedAt,
      });
      const elsewhere = {
        ...ada,
        workspaceId: await database.store.addWorkspace({
          memberOf: mentionPeople.ada,
        }),
      };

      expect(await verdicts.recent({ ...elsewhere, limit: 10 })).toEqual([]);
      expect(
        await verdicts.decidedSince({
          ...elsewhere,
          since: new Date(0),
          limit: 10,
        }),
      ).toEqual([]);
      expect(
        await verdicts.override({
          ...elsewhere,
          mentionId: held.id,
          override: 'hide',
          at: decidedAt,
        }),
      ).toBeNull();
      expect(await verdicts.find({ mentionId: held.id })).toMatchObject({
        override: null,
      });
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'DrizzleMentionVerdictRepository decisions since a moment',
  () => {
    const day = 86_400_000;
    const now = new Date('2026-12-04T12:00:00.000Z');
    const ago = (days: number) => new Date(now.getTime() - days * day);
    const since = ago(7);

    it('lists the person’s mentions decided since a moment, the latest decision first, dating an override as the decision', async () => {
      const { verdicts, judged } = VerdictsDatabase.required(opened);
      await judged({ externalId: 'comment/1', decidedAt: ago(5) });
      await judged({ externalId: 'comment/2', decidedAt: ago(2) });
      await judged({ externalId: 'comment/3', decidedAt: ago(14) });
      await judged({
        externalId: 'comment/4',
        decidedAt: ago(10),
        overriddenAt: ago(1),
      });

      const listed = await verdicts.decidedSince({
        ...ada,
        since,
        limit: 10,
      });

      expect(listed.map(({ mention: held }) => held.externalId)).toEqual([
        'comment/4',
        'comment/2',
        'comment/1',
      ]);
      expect(
        await verdicts.decidedSince({
          ...grace,
          since,
          limit: 10,
        }),
      ).toEqual([]);
    });
  },
);
