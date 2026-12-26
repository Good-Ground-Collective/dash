import { describe, expect, it } from 'vitest';

import {
  adaId,
  graceId,
  linusId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { ObjectivesHarness } from '#src/objectives/__tests__/support/objectives-harness.ts';
import { Served } from '#src/objectives/__tests__/support/served-objectives.ts';
import { objectiveAttentionSchema } from '#src/objectives/contracts/objective-attention/objective-attention.ts';

Served.install();

class Requested {
  static async attention(id: string, userId?: string) {
    const harness = await Served.synced();
    return (await harness.start()).inject({
      url: `/objectives/${id}/attention`,
      headers: userId === undefined ? {} : ObjectivesHarness.cookie(userId),
    });
  }
}

describe('GET /objectives/:id/attention', () => {
  it('needs a signed-in person', async () => {
    const response = await Requested.attention('E1');

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' });
  });

  it.each([
    ['an id that names nothing', 'E_unknown', adaId],
    ['a ticket', 'T1', adaId],
    ['another workspace’s objective', 'E1', graceId],
  ])('answers 404 for %s', async (_label, id, userId) => {
    const response = await Requested.attention(id, userId);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'OBJECTIVE_NOT_FOUND' });
  });

  it.each(['PVT_launch', 'E1'])(
    'answers %s for any member of the workspace',
    async (id) => {
      const response = await Requested.attention(id, linusId);

      expect(response.statusCode).toBe(200);
      expect(objectiveAttentionSchema.parse(response.json())).toEqual({
        items: [],
        incomplete: [],
      });
    },
  );
});
