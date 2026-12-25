import { afterEach, describe, expect, it } from 'vitest';

import { MissionsHarness } from '#src/missions/__tests__/support/missions-harness.ts';

let served: MissionsHarness;

afterEach(async () => {
  await served.stop();
});

describe('POST /objectives/:id/mission/stop from a workspace the person has left', () => {
  it('answers 409 and queues and announces nothing', async () => {
    served = await MissionsHarness.start();
    await served.trackObjectives({
      provider: 'github',
      epics: [
        {
          nodeId: 'epicNode',
          url: 'https://github.com/example/widgets/issues/662',
        },
      ],
    });
    await served.keepStatus({ changes: { repository: 'example/widgets' } });
    const announced = served.eventsOf('mission.updated').length;
    served.accounts.tables.workspaceMember.splice(0);

    const response = await served.requestStop({ id: 'epicNode' });

    expect(response.statusCode).toBe(409);
    expect(response.body).toMatchObject({ code: 'NO_ACTIVE_WORKSPACE' });
    expect(served.stops.all()).toEqual([]);
    expect(served.eventsOf('mission.updated')).toHaveLength(announced);
  });
});
