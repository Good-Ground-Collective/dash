import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { BriefingRuns } from '#src/briefing/__tests__/support/briefing-runs.ts';
import { BriefingsDatabase } from '#src/briefing/__tests__/support/briefings-database.ts';
import {
  briefedPeople,
  DeploymentBeforeBriefingWorkspaces,
  type StoredRun,
} from '#src/briefing/repositories/briefings/__tests__/support/deployment-before-briefing-workspaces.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const databaseUrl = inject('databaseUrl');
const older = 'f0000000-0000-4000-8000-00000000000b';
const newer = 'f0000000-0000-4000-8000-00000000000a';
const oldest = '2026-01-01T00:00:00Z';
const middle = '2026-02-01T00:00:00Z';
const latest = '2026-03-01T00:00:00Z';

/** What a run that no workspace could take looks like: kept, with no owner and no text. */
const unowned = { userId: null, sections: null, paragraphs: null };

describe.skipIf(databaseUrl === null)(
  'giving briefing runs a workspace, with the founding workspace',
  () => {
    let deployment: DeploymentBeforeBriefingWorkspaces | undefined;
    let before: Record<string, StoredRun> = {};
    let after: Record<string, StoredRun> = {};
    let spent = 0;

    beforeAll(async () => {
      const opened = await DeploymentBeforeBriefingWorkspaces.open({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_briefing_workspaces_founding',
        workspaces: [
          { id: older, createdAt: oldest },
          { id: newer, createdAt: middle },
          { id: foundingWorkspaceId, createdAt: latest },
        ],
      });
      deployment = opened;
      ({ before, after, spent } = await opened.upgradeEveryCase({
        founding: foundingWorkspaceId,
        older,
        newer,
      }));
    });

    afterAll(async () => {
      await deployment?.database.close();
    });

    it.each([
      ['a founding member', 'foundingMember', 'ada', foundingWorkspaceId],
      ['a member of two others', 'twoElsewhere', 'grace', older],
      ['a person by when they joined', 'joinedOneLater', 'linus', newer],
    ] as const)('places the run of %s', (_label, name, person, workspaceId) => {
      expect(after[name]).toEqual({
        ...before[name],
        userId: briefedPeople[person],
        workspaceId,
      });
    });

    it.each(['joinedOnlyLater', 'inNoWorkspace', 'deletedPerson'])(
      'keeps %s in the founding workspace with no owner and no text',
      (name) => {
        expect(after[name]).toEqual({
          ...before[name],
          ...unowned,
          workspaceId: foundingWorkspaceId,
        });
      },
    );

    it('deletes no run and leaves the month’s spend as it was', async () => {
      expect(Object.keys(after).toSorted()).toEqual(
        Object.keys(before).toSorted(),
      );
      await expect(deployment?.monthSpend()).resolves.toBe(spent);
      expect(spent).toBe(6000);
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'giving briefing runs a workspace without the founding one',
  () => {
    let deployment: DeploymentBeforeBriefingWorkspaces | undefined;

    beforeAll(async () => {
      deployment = await DeploymentBeforeBriefingWorkspaces.open({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_briefing_workspaces_oldest',
        workspaces: [
          { id: newer, createdAt: middle },
          { id: older, createdAt: oldest },
        ],
      });
      await deployment.join({ person: 'ada', workspaceId: newer });
      await deployment.addRun({ name: 'member', person: 'ada' });
      await deployment.addRun({ name: 'inNoWorkspace', person: 'loner' });
      await deployment.upgrade();
    });

    afterAll(async () => {
      await deployment?.database.close();
    });

    it('places a member’s run and keeps the rest in the first workspace', async () => {
      await expect(deployment?.runs()).resolves.toMatchObject({
        member: { userId: briefedPeople.ada, workspaceId: newer },
        inNoWorkspace: { ...unowned, workspaceId: older },
      });
      await expect(deployment?.workspaceIds()).resolves.toEqual([newer, older]);
    });

    it('deletes a workspace’s runs with the workspace', async () => {
      await deployment?.database.system
        .delete(workspaceTable)
        .where(eq(workspaceTable.id, newer));

      await expect(deployment?.runs()).resolves.not.toHaveProperty('member');
      await expect(deployment?.runs()).resolves.toHaveProperty('inNoWorkspace');
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'giving briefing runs a workspace on a database with none',
  () => {
    const opened: DeploymentBeforeBriefingWorkspaces[] = [];

    const openEmpty = async (name: string) => {
      const deployment = await DeploymentBeforeBriefingWorkspaces.open({
        serverUrl: databaseUrl ?? '',
        name,
        workspaces: [],
      });
      opened.push(deployment);
      return deployment;
    };

    afterAll(async () => {
      await Promise.all(opened.map(async ({ database }) => database.close()));
    });

    it('founds Good Ground Collective with its people and gives it every run', async () => {
      const deployment = await openEmpty('dash_test_briefing_workspaces_none');
      await deployment.addRun({ name: 'ada', person: 'ada' });
      await deployment.addRun({ name: 'deletedPerson', person: null });
      const spent = await deployment.monthSpend();

      await deployment.upgrade();

      await expect(deployment.runs()).resolves.toMatchObject({
        ada: {
          userId: briefedPeople.ada,
          workspaceId: foundingWorkspaceId,
          sections: [[{ text: 'ada', href: null }]],
        },
        deletedPerson: { ...unowned, workspaceId: foundingWorkspaceId },
      });
      await expect(deployment.monthSpend()).resolves.toBe(spent);
      await expect(deployment.memberships()).resolves.toEqual(
        Object.values(briefedPeople).map((userId, index) => ({
          workspaceId: foundingWorkspaceId,
          userId,
          role: index === 0 ? 'owner' : 'member',
        })),
      );
    });

    it('founds no workspace when there is no run to place', async () => {
      const deployment = await openEmpty(
        'dash_test_briefing_workspaces_untouched',
      );

      await deployment.upgrade();

      await expect(deployment.workspaceIds()).resolves.toEqual([]);
    });
  },
);

describe.skipIf(databaseUrl === null)('briefing table constraints', () => {
  let store: BriefingsDatabase | undefined;

  beforeAll(async () => {
    store = await BriefingsDatabase.open({
      serverUrl: databaseUrl ?? '',
      name: 'dash_test_briefing_constraints',
    });
    await store.reset();
  });

  afterAll(async () => {
    await store?.close();
  });

  it('rejects an unknown failure reason in the database', async () => {
    const { database } = BriefingsDatabase.required(store);

    await expect(
      database.system.execute(sql`
        insert into briefing (workspace_id, trigger, status, started_at, finished_at, error, failure_reason)
        values (${foundingWorkspaceId}, 'manual', 'failed', now(), now(), 'error', 'unknown')
      `),
    ).rejects.toThrow();
  });

  it('refuses a failed run without an error note', async () => {
    const { briefings } = BriefingsDatabase.required(store);

    await expect(
      briefings.record(BriefingRuns.failed({ error: null })),
    ).rejects.toThrow();
  });

  it('refuses negative token counts and cost', async () => {
    const { briefings } = BriefingsDatabase.required(store);

    await expect(
      briefings.record(
        BriefingRuns.succeeded({
          tokens: { input: -1, cachedInput: 0, output: 0, reasoning: 0 },
        }),
      ),
    ).rejects.toThrow();
    await expect(
      briefings.record(BriefingRuns.succeeded({ costMicroUsd: -1 })),
    ).rejects.toThrow();
  });
});
