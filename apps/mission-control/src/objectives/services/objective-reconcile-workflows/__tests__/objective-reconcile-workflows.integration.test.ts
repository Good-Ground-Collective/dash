import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';

import {
  connectedSources,
  DbosConnectFixture,
} from '#src/objectives/__tests__/support/connect/dbos-connect-fixture.ts';
import { adaId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');

describe.skipIf(databaseUrl === null)('A connect on DBOS', () => {
  const fixture = new DbosConnectFixture();

  beforeAll(async () => {
    if (databaseUrl !== null) {
      await fixture.launch({ databaseUrl, database: 'dash_test_connect' });
    }
  });

  afterAll(async () => {
    await fixture.stop();
  });

  it('reads the workspace’s never-read connections, whoever added them, leaves one read moments ago to the throttled refresh and reads none of another workspace’s', async () => {
    const { adas, colleagues, justRead } = connectedSources;

    await fixture.connect({ userId: adaId, workspaceId: foundingWorkspaceId });

    await vi.waitFor(
      async () => {
        expect(
          await fixture.workflowsOf('objectiveReconcilePerson'),
        ).toMatchObject([{ status: 'SUCCESS' }]);
        expect(fixture.read.toSorted()).toEqual([adas, colleagues]);
      },
      { timeout: 15_000, interval: 100 },
    );
    const started = await fixture.workflowsOf('objectiveReconcileConnection');
    expect(started.map(({ connectionId }) => connectionId).toSorted()).toEqual([
      adas,
      colleagues,
    ]);
    expect(await fixture.workflowsOf('objectiveRefreshConnection')).toEqual([
      { connectionId: justRead, status: 'DELAYED' },
    ]);
  }, 30_000);
});
