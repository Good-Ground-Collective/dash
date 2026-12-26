import type { InjectOptions } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  adaId,
  linusId,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';
import { WorkspacePermissionDeniedError } from '#src/workspaces/errors.ts';

const status = {
  connectionId: ownedId,
  scopeNodeId: 'PVT_launch',
  statusName: 'Ready for Refinement',
};

const change: InjectOptions = {
  method: 'PUT',
  url: '/objectives/status-stages',
  payload: { ...status, stage: 'review' },
};

const reset: InjectOptions = {
  method: 'DELETE',
  url: '/objectives/status-stages',
  query: status,
};

let harness: ObjectivesHarness;

class StatusStageRequests {
  static async send(options: InjectOptions, userId?: string) {
    return (await harness.start()).inject(
      userId === undefined
        ? options
        : { ...options, headers: ObjectivesHarness.cookie(userId) },
    );
  }
}

beforeEach(() => {
  harness = new ObjectivesHarness();
});

afterEach(async () => {
  await harness.stop();
});

describe('/objectives/status-stages', () => {
  it('lists no status', async () => {
    const response = await StatusStageRequests.send(
      { url: '/objectives/status-stages' },
      linusId,
    );

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ lists: [] });
  });

  it.each([change, reset])(
    'answers 404 STATUS_NOT_FOUND to $method from someone who may change connections',
    async (write) => {
      const response = await StatusStageRequests.send(write, adaId);

      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ code: 'STATUS_NOT_FOUND' });
    },
  );

  it.each([change, reset])(
    'refuses $method from a plain member with 403',
    async (write) => {
      const response = await StatusStageRequests.send(write, linusId);

      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({
        code: new WorkspacePermissionDeniedError().code,
      });
    },
  );

  it('needs a signed-in person to read, change or reset', async () => {
    const answers = await Promise.all(
      [{ url: '/objectives/status-stages' }, change, reset].map(async (call) =>
        StatusStageRequests.send(call),
      ),
    );

    expect(answers.map(({ statusCode }) => statusCode)).toEqual([
      401, 401, 401,
    ]);
  });
});
