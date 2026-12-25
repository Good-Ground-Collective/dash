import { afterEach, describe, expect, it } from 'vitest';

import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import {
  adaId,
  graceId,
  linusId,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  launchRefinement,
  ServedStatusStages,
} from '#src/objectives/exposures/status-stage-routes/__tests__/support/served-status-stages.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { WorkspacePermissionDeniedError } from '#src/workspaces/errors.ts';

const served = new ServedStatusStages();

interface Lists {
  lists: {
    statuses: {
      statusName: string;
      defaultStage: string;
      overrideStage: string | null;
    }[];
  }[];
}

afterEach(async () => {
  await served.stop();
});

describe('GET /objectives/status-stages', () => {
  it('lists every status a read found under the Project it belongs to, with its default stage and no choice', async () => {
    const harness = await served.harness();

    const response = await ServedStatusStages.request({
      harness,
      method: 'GET',
      userId: adaId,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      lists: [
        {
          connectionId: ownedId,
          provider: 'github',
          scopeNodeId: 'PVT_launch',
          title: 'Launch',
          account: 'acme',
          statuses: [
            {
              statusName: 'Ready for Refinement',
              defaultStage: 'todo',
              overrideStage: null,
            },
          ],
        },
      ],
    });
  });

  it('shows a status a later read sees for the first time with its default stage', async () => {
    const harness = await served.harness();
    const { epic } = ObjectivesFixtures;
    harness.tracker.snapshot = {
      ...harness.tracker.snapshot,
      epics: [
        epic({
          externalId: 'E1',
          statusName: 'Ready for Refinement',
          stage: 'todo',
        }),
        epic({
          externalId: 'E2',
          statusName: 'Awaiting Sign-off',
          stage: 'review',
        }),
      ],
    };

    await harness.sync();

    const response = await ServedStatusStages.request({
      harness,
      method: 'GET',
      userId: adaId,
    });
    expect(response.json<Lists>().lists[0]?.statuses).toContainEqual({
      statusName: 'Awaiting Sign-off',
      defaultStage: 'review',
      overrideStage: null,
    });
  });
});

describe('PUT /objectives/status-stages', () => {
  it('saves a stage for a status, re-stages what is stored and tells every browser', async () => {
    const harness = await served.harness();
    const events: LiveEvent[] = [];
    harness.liveEvents.subscribe((event) => events.push(event));

    const response = await ServedStatusStages.request({
      harness,
      method: 'PUT',
      userId: adaId,
      body: { ...launchRefinement, stage: 'review' },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<Lists>().lists[0]?.statuses).toEqual([
      {
        statusName: 'Ready for Refinement',
        defaultStage: 'todo',
        overrideStage: 'review',
      },
    ]);
    expect(ServedStatusStages.storedStages(harness)).toEqual([
      'review',
      'review',
    ]);
    expect(events).toEqual([
      {
        type: 'objectives.synced',
        audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
        data: { connectionId: ownedId },
      },
    ]);
  });

  it('keeps the chosen stage through the next read of the tracker', async () => {
    const harness = await served.harness();
    await ServedStatusStages.request({
      harness,
      method: 'PUT',
      userId: adaId,
      body: { ...launchRefinement, stage: 'doing' },
    });

    await harness.sync();

    expect(ServedStatusStages.storedStages(harness)).toEqual([
      'doing',
      'doing',
    ]);
  });
});

describe('DELETE /objectives/status-stages', () => {
  it('puts a status back in its default stage, now and on the next read', async () => {
    const harness = await served.harness();
    await ServedStatusStages.request({
      harness,
      method: 'PUT',
      userId: adaId,
      body: { ...launchRefinement, stage: 'done' },
    });

    const response = await ServedStatusStages.request({
      harness,
      method: 'DELETE',
      userId: adaId,
      query: launchRefinement,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<Lists>().lists[0]?.statuses[0]?.overrideStage).toBe(
      null,
    );
    expect(ServedStatusStages.storedStages(harness)).toEqual(['todo', 'todo']);
    await harness.sync();
    expect(ServedStatusStages.storedStages(harness)).toEqual(['todo', 'todo']);
  });
});

describe('authorization on /objectives/status-stages', () => {
  it('needs a signed-in person to read, change or reset', async () => {
    const harness = await served.harness();

    const answers = await Promise.all([
      ServedStatusStages.request({ harness, method: 'GET' }),
      ServedStatusStages.request({
        harness,
        method: 'PUT',
        body: { ...launchRefinement, stage: 'review' },
      }),
      ServedStatusStages.request({
        harness,
        method: 'DELETE',
        query: launchRefinement,
      }),
    ]);

    expect(answers.map(({ statusCode }) => statusCode)).toEqual([
      401, 401, 401,
    ]);
    expect(ServedStatusStages.storedStages(harness)).toEqual(['todo', 'todo']);
  });

  it('shows a member of another workspace none of its statuses and refuses their change or reset with 404', async () => {
    const harness = await served.harness();

    const read = await ServedStatusStages.request({
      harness,
      method: 'GET',
      userId: graceId,
    });
    const change = await ServedStatusStages.request({
      harness,
      method: 'PUT',
      userId: graceId,
      body: { ...launchRefinement, stage: 'done' },
    });
    const reset = await ServedStatusStages.request({
      harness,
      method: 'DELETE',
      userId: graceId,
      query: launchRefinement,
    });

    expect(read.json()).toEqual({ lists: [] });
    expect([change.statusCode, reset.statusCode]).toEqual([404, 404]);
    expect(change.json()).toMatchObject({ code: 'STATUS_NOT_FOUND' });
    expect(ServedStatusStages.storedStages(harness)).toEqual(['todo', 'todo']);
  });
});

describe('changing /objectives/status-stages without connections:manage', () => {
  const denied = new WorkspacePermissionDeniedError().code;

  it('refuses a plain member’s change with 403, storing and announcing nothing, where an owner’s is saved', async () => {
    const harness = await served.harness();
    const events: LiveEvent[] = [];
    harness.liveEvents.subscribe((event) => events.push(event));
    const change = async (userId: string) =>
      ServedStatusStages.request({
        harness,
        method: 'PUT',
        userId,
        body: { ...launchRefinement, stage: 'review' },
      });

    const refused = await change(linusId);

    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ code: denied });
    expect(ServedStatusStages.storedStages(harness)).toEqual(['todo', 'todo']);
    expect(events).toEqual([]);
    expect((await change(adaId)).statusCode).toBe(200);
  });

  it('refuses a plain member’s reset with 403, keeping the chosen stage, where an owner’s is applied', async () => {
    const harness = await served.harness();
    await ServedStatusStages.request({
      harness,
      method: 'PUT',
      userId: adaId,
      body: { ...launchRefinement, stage: 'done' },
    });
    const events: LiveEvent[] = [];
    harness.liveEvents.subscribe((event) => events.push(event));
    const reset = async (userId: string) =>
      ServedStatusStages.request({
        harness,
        method: 'DELETE',
        userId,
        query: launchRefinement,
      });

    const refused = await reset(linusId);

    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ code: denied });
    expect(ServedStatusStages.storedStages(harness)).toEqual(['done', 'done']);
    expect(events).toEqual([]);
    expect((await reset(adaId)).statusCode).toBe(200);
  });

  it('lets a plain member read the statuses', async () => {
    const harness = await served.harness();

    const response = await ServedStatusStages.request({
      harness,
      method: 'GET',
      userId: linusId,
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<Lists>().lists).toHaveLength(1);
  });
});

describe('validation on /objectives/status-stages', () => {
  it('refuses a status the tracker never reported, and a stage Dash does not have', async () => {
    const harness = await served.harness();

    const unseen = await ServedStatusStages.request({
      harness,
      method: 'PUT',
      userId: adaId,
      body: { ...launchRefinement, statusName: 'Never Seen', stage: 'done' },
    });
    const unknownStage = await ServedStatusStages.request({
      harness,
      method: 'PUT',
      userId: adaId,
      body: { ...launchRefinement, stage: 'blocked' },
    });

    expect([unseen.statusCode, unknownStage.statusCode]).toEqual([404, 400]);
  });
});
