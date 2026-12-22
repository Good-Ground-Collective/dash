import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AgentProfilesHarness } from '#src/agent-profiles/__tests__/support/agent-profiles-harness.ts';

const path = '/api/agent-profiles';

let harness: AgentProfilesHarness;
let id: string;
beforeEach(async () => {
  harness = await AgentProfilesHarness.start();
  id = await harness.createdId('Scout');
  harness.published.length = 0;
});
afterEach(async () => {
  await harness.stop();
});

describe('PUT /api/agent-profiles/:id/benches', () => {
  it('assigns benches that both profile reads then name, and tells the owner', async () => {
    const forge = await harness.benchId('Forge');
    const anvil = await harness.benchId('Anvil');
    const benches = [
      { benchId: anvil, benchName: 'Anvil', isDefault: false },
      { benchId: forge, benchName: 'Forge', isDefault: true },
    ];

    const assigned = await harness.assign({ id, benchIds: [forge, anvil] });

    expect(assigned).toMatchObject({ statusCode: 200, body: { benches } });
    expect(
      await harness.request({ method: 'GET', url: `${path}/${id}` }),
    ).toMatchObject({ statusCode: 200, body: { id, benches } });
    expect(await harness.request({ method: 'GET', url: path })).toMatchObject({
      body: { profiles: [{ benches }] },
    });
    expect(harness.published).toEqual([
      {
        type: 'agent-profiles.updated',
        audience: { kind: 'person', userId: harness.ownerId() },
        data: { id },
      },
    ]);
  });

  it('replaces the whole assignment, and an empty list removes it', async () => {
    const forge = await harness.benchId('Forge');
    const anvil = await harness.benchId('Anvil');
    await harness.assign({ id, benchIds: [forge] });

    const replaced = await harness.assign({ id, benchIds: [anvil] });
    const emptied = await harness.assign({
      id,
      benchIds: [],
      defaultBenchId: null,
    });

    expect(replaced.body).toMatchObject({
      benches: [{ benchId: anvil, isDefault: true }],
    });
    expect(emptied).toMatchObject({ statusCode: 200, body: { benches: [] } });
  });
});

describe('the benches an assignment is refused for', () => {
  it('answers 400 DEFAULT_BENCH_REQUIRED without a default among the listed benches, and writes nothing', async () => {
    const forge = await harness.benchId('Forge');
    const anvil = await harness.benchId('Anvil');

    const answers = [
      await harness.assign({ id, benchIds: [forge], defaultBenchId: null }),
      await harness.assign({ id, benchIds: [forge], defaultBenchId: anvil }),
      await harness.assign({ id, benchIds: [], defaultBenchId: anvil }),
    ];

    for (const answer of answers) {
      expect(answer).toMatchObject({
        statusCode: 400,
        body: { code: 'DEFAULT_BENCH_REQUIRED' },
      });
    }
    expect(
      await harness.request({ method: 'GET', url: `${path}/${id}` }),
    ).toMatchObject({ body: { benches: [] } });
    expect(harness.published).toEqual([]);
  });

  it('answers 404 BENCH_NOT_FOUND for another person’s bench and for none, and writes nothing', async () => {
    const forge = await harness.benchId('Forge');
    const anvil = await harness.benchId('Anvil');
    const graces = await harness.benchId('Loom', 'grace@example.com');
    await harness.assign({ id, benchIds: [forge] });
    harness.published.length = 0;

    for (const unowned of [graces, crypto.randomUUID()]) {
      expect(
        await harness.assign({ id, benchIds: [anvil, unowned] }),
      ).toMatchObject({ statusCode: 404, body: { code: 'BENCH_NOT_FOUND' } });
    }
    expect(
      await harness.request({ method: 'GET', url: `${path}/${id}` }),
    ).toMatchObject({ body: { benches: [{ benchId: forge }] } });
    expect(harness.published).toEqual([]);
  });

  it('refuses a bench listed twice with 400', async () => {
    const forge = await harness.benchId('Forge');

    const answer = await harness.assign({ id, benchIds: [forge, forge] });

    expect(answer.statusCode).toBe(400);
  });
});

describe('GET /api/agent-profiles/:id', () => {
  it('answers 404 AGENT_PROFILE_NOT_FOUND for another person’s profile', async () => {
    expect(
      await harness.request({
        method: 'GET',
        url: `${path}/${id}`,
        cookie: harness.otherCookie,
      }),
    ).toMatchObject({
      statusCode: 404,
      body: { code: 'AGENT_PROFILE_NOT_FOUND' },
    });
  });

  it('answers 401 SIGN_IN_REQUIRED without a person’s session', async () => {
    expect(
      await harness.request({
        method: 'GET',
        url: `${path}/${id}`,
        cookie: null,
      }),
    ).toMatchObject({ statusCode: 401, body: { code: 'SIGN_IN_REQUIRED' } });
  });
});
