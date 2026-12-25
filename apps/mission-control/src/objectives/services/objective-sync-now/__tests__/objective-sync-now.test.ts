import { describe, expect, it } from 'vitest';

import {
  adaId,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { Served } from '#src/objectives/__tests__/support/served-objectives.ts';
import { ObjectiveSyncCooldownError } from '#src/objectives/errors.ts';
import { WindowObjectiveSyncCooldown } from '#src/objectives/services/objective-sync-now/objective-sync-cooldown.ts';
import { CooledObjectiveSyncNow } from '#src/objectives/services/objective-sync-now/objective-sync-now.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

Served.install();

const request = {
  userId: adaId,
  workspaceId: foundingWorkspaceId,
  objectiveId: 'PVT_launch',
};

describe('CooledObjectiveSyncNow', () => {
  it('lets only one of two concurrent requests start a read', async () => {
    const { records } = await Served.synced();
    const started: string[] = [];
    const syncNow = new CooledObjectiveSyncNow({
      reader: records,
      syncStates: records,
      cooldown: new WindowObjectiveSyncCooldown(),
      workflows: {
        syncConnection: async ({ connectionId }) => {
          started.push(connectionId);
        },
      },
    });

    const results = await Promise.allSettled([
      syncNow.start(request),
      syncNow.start(request),
    ]);

    expect(results.map(({ status }) => status).toSorted()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(results).toContainEqual({
      status: 'rejected',
      reason: expect.any(ObjectiveSyncCooldownError),
    });
    expect(started).toEqual([ownedId]);
  });

  it('rejects with the enqueue’s own error', async () => {
    const { records } = await Served.synced();
    const failure = new Error('queue down');
    const syncNow = new CooledObjectiveSyncNow({
      reader: records,
      syncStates: records,
      cooldown: new WindowObjectiveSyncCooldown(),
      workflows: { syncConnection: () => Promise.reject(failure) },
    });

    await expect(syncNow.start(request)).rejects.toBe(failure);
    await expect(syncNow.start(request)).rejects.toBe(failure);
  });
});
