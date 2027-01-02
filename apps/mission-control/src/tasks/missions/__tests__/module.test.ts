import type { SandboxMark } from '@dash/integrations-core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { taskObjectives } from '#src/tasks/__tests__/support/in-memory-objective-links.ts';
import { MissionStartHarness } from '#src/tasks/__tests__/support/missions/mission-start-harness.ts';
import { missionFixtureIds } from '#src/tasks/missions/__tests__/support/proposed-mission-fixtures.ts';
import {
  type MissionStartBody,
  startedMissionSchema,
} from '#src/tasks/missions/contracts/mission-start-routes.ts';
import { ServedReadiness } from '#src/tasks/missions/__tests__/support/served-readiness.ts';

let served: ServedReadiness;

beforeEach(async () => {
  served = await ServedReadiness.start();
});

afterEach(async () => {
  await served.stop();
});

describe('GET /objectives/:id/mission/readiness', () => {
  it('answers the five checks in order and is not ready when one fails', async () => {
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
        { id: 'host', status: 'pass', detail: null },
        {
          id: 'claude',
          status: 'pass',
          detail:
            '“Work” has 100% of its five-hour window left; no reset is due.',
        },
      ],
      preparation: {
        helps: true,
        available: false,
        reason: 'The agent has no GitHub identity.',
        repository: null,
        suggestedRepositories: [],
      },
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

describe('POST /objectives/:id/mission/start on a Personal bench', () => {
  let missions: MissionStartHarness;

  beforeEach(async () => {
    missions = await MissionStartHarness.start();
    const { principals } = missions.harness.accounts.repository;
    const desk = principals.get(missions.deskId);
    if (desk === undefined) {
      throw new TypeError('The desk bench is not paired');
    }
    principals.set(desk.id, { ...desk, personal: true });
  });

  afterEach(async () => {
    await missions.harness.stop();
  });

  it('refuses a colleague and stores nothing', async () => {
    const answer = await missions.begin(
      {},
      taskObjectives.githubEpic,
      missions.harness.otherCookie,
    );

    await missions.expectRefusal(answer, {
      statusCode: 409,
      code: 'TASK_BENCH_PERSONAL',
    });
  });

  it('starts its pairer’s mission', async () => {
    const answer = await missions.begin();

    expect(answer.statusCode).toBe(201);
  });
});

/** What a start was sent, with a `sandbox` the route takes from nobody. */
type SentSettings = Partial<MissionStartBody> & { sandbox?: SandboxMark };

class StartedSandbox {
  /** Where the task a start stored runs. */
  static async of(missions: MissionStartHarness, sent: SentSettings) {
    const answer = await missions.begin(sent);
    const { taskId } = startedMissionSchema.parse(answer.body);
    const task = await missions.harness.storedTask(taskId);
    return task?.mission?.settings.sandbox;
  }
}

describe('POST /objectives/:id/mission/start on work marked for the host', () => {
  let missions: MissionStartHarness;
  const needsMac = { statusCode: 409, code: 'TASK_HOST_NEEDS_MAC' };
  const unconfirmed = { statusCode: 409, code: 'TASK_HOST_NOT_CONFIRMED' };

  beforeEach(async () => {
    missions = await MissionStartHarness.start();
    await missions.reportDesk('darwin');
    missions.markHost();
  });

  afterEach(async () => {
    await missions.harness.stop();
  });

  it.each([{}, { hostConfirmed: false }])(
    'refuses %o on a Mac, storing and announcing nothing',
    async (changes) => {
      const announced = missions.harness.published.length;

      await missions.expectRefusal(await missions.begin(changes), unconfirmed);

      expect(missions.harness.published).toHaveLength(announced);
    },
  );

  it('starts on the host once confirmed on a Mac', async () => {
    await expect(
      StartedSandbox.of(missions, { hostConfirmed: true }),
    ).resolves.toBe('host');
  });

  it.each([{}, { hostConfirmed: true }])(
    'refuses %o on a Linux bench as no Mac',
    async (changes) => {
      await missions.reportDesk('linux');

      await missions.expectRefusal(await missions.begin(changes), needsMac);
    },
  );

  it('refuses a bench that reports an operating system that is not exactly darwin', async () => {
    await missions.reportDesk('Darwin');

    await missions.expectRefusal(
      await missions.begin({ hostConfirmed: true }),
      needsMac,
    );
  });

  it('refuses a mark added since the person saw the objective unmarked', async () => {
    const { holdings } = missions.harness;
    holdings.store(taskObjectives.githubEpic, {});
    const seen = await missions.harness.request({
      method: 'GET',
      url: `/objectives/${taskObjectives.githubEpic}/mission/readiness?agentId=${missions.agentId}`,
    });
    expect(seen.statusCode).toBe(200);
    expect(seen.body).toMatchObject({
      checks: [{ id: 'host', status: 'pass', detail: null }],
    });
    holdings.store(taskObjectives.githubEpic, { sandbox: 'host' });

    await missions.expectRefusal(await missions.begin(), unconfirmed);
  });
});

describe('POST /objectives/:id/mission/start sent a sandbox', () => {
  let missions: MissionStartHarness;

  beforeEach(async () => {
    missions = await MissionStartHarness.start();
    await missions.reportDesk('darwin');
  });

  afterEach(async () => {
    await missions.harness.stop();
  });

  it('ignores a sent sandbox of container', async () => {
    missions.markHost();
    const sent: SentSettings = { sandbox: 'container' };

    await missions.expectRefusal(await missions.begin(sent), {
      statusCode: 409,
      code: 'TASK_HOST_NOT_CONFIRMED',
    });
    await expect(
      StartedSandbox.of(missions, { ...sent, hostConfirmed: true }),
    ).resolves.toBe('host');
  });

  it.each<SentSettings>([{ sandbox: 'host' }, { hostConfirmed: true }])(
    'keeps unmarked work in a container when sent %o',
    async (sent) => {
      await missions.reportDesk('linux');

      await expect(StartedSandbox.of(missions, sent)).resolves.toBe(
        'container',
      );
    },
  );
});

describe('POST /objectives/:id/mission/start sent a network', () => {
  let missions: MissionStartHarness;

  beforeEach(async () => {
    missions = await MissionStartHarness.start();
  });

  afterEach(async () => {
    await missions.harness.stop();
  });

  async function startedNetwork(sent: SentSettings) {
    const answer = await missions.begin(sent);
    const { taskId } = startedMissionSchema.parse(answer.body);
    return (await missions.harness.storedTask(taskId))?.network;
  }

  it('stores internet when none is sent', async () => {
    await expect(startedNetwork({})).resolves.toBe('internet');
  });

  it('stores local when asked, and shows it on the objective', async () => {
    await expect(startedNetwork({ network: 'local' })).resolves.toBe('local');

    const shown = await missions.harness.request({
      method: 'GET',
      url: `/objectives/${taskObjectives.githubEpic}/mission`,
    });
    expect(shown.body).toMatchObject({ missionChat: { network: 'local' } });
  });

  it('stores internet for a host mission, which is not cut off', async () => {
    await missions.reportDesk('darwin');
    missions.markHost();

    await expect(
      startedNetwork({ network: 'local', hostConfirmed: true }),
    ).resolves.toBe('internet');
  });

  it('refuses a service principal asking for local, and queues nothing', async () => {
    const cookie = await missions.harness.accounts.forgeSession({
      userId: missions.deskId,
    });

    const answer = await missions.begin(
      { network: 'local' },
      taskObjectives.githubEpic,
      cookie,
    );

    expect(answer.statusCode).toBe(401);
    await expect(missions.threadCount()).resolves.toBe(0);
  });
});
