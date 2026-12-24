import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { missionFixtureIds } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import { ServedReadiness } from '#src/tasks/missions/__tests__/support/served-readiness.ts';

let served: ServedReadiness;

beforeEach(async () => {
  served = await ServedReadiness.start();
});

afterEach(async () => {
  await served.stop();
});

describe('GET /objectives/:id/mission/readiness', () => {
  it('answers the four checks in order and is not ready when one fails', async () => {
    const response = await served.readiness();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      ready: false,
      checks: [
        {
          id: 'breakdown',
          status: 'fail',
          detail:
            'Tickets block each other in a cycle: acme/app#1, acme/app#2.',
        },
        {
          id: 'github',
          status: 'fail',
          detail: 'The agent has no GitHub identity.',
        },
        { id: 'bench', status: 'pass', detail: null },
        {
          id: 'claude',
          status: 'pass',
          detail:
            '“Work” has 100% of its five-hour window left; no reset is due.',
        },
      ],
    });
  });

  it('answers 401 without a session', async () => {
    const response = await served.readiness({ person: null });

    expect(response.statusCode).toBe(401);
  });

  it.each([
    [{ id: 'E_unknown' }, 'OBJECTIVE_NOT_FOUND'],
    [{ person: missionFixtureIds.laptop }, 'OBJECTIVE_NOT_FOUND'],
    [{ agentId: missionFixtureIds.desk }, 'AGENT_PROFILE_NOT_FOUND'],
  ])('answers 404 for %o', async (change, code) => {
    const response = await served.readiness(change);

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code });
  });
});
