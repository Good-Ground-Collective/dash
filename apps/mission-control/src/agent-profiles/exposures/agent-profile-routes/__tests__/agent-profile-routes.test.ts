import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AgentProfilesHarness } from '#src/agent-profiles/__tests__/support/agent-profiles-harness.ts';

const path = '/api/agent-profiles';
const unknownId = '00000000-0000-4000-8000-00000000dead';

let harness: AgentProfilesHarness;
beforeEach(async () => {
  harness = await AgentProfilesHarness.start();
});
afterEach(async () => {
  await harness.stop();
});

describe('POST and GET /api/agent-profiles', () => {
  it('creates a profile with 201 and lists it to its owner alone', async () => {
    const created = await harness.request({
      method: 'POST',
      url: path,
      payload: { name: '  Scout ', plugins: ['rules@market'] },
    });

    expect(created).toMatchObject({
      statusCode: 201,
      body: {
        name: 'Scout',
        persona: '',
        personaEnabled: true,
        plugins: ['rules@market'],
        archivedAt: null,
      },
    });
    expect(await harness.request({ method: 'GET', url: path })).toMatchObject({
      body: { profiles: [{ name: 'Scout' }] },
    });
    expect(
      await harness.request({
        method: 'GET',
        url: path,
        cookie: harness.otherCookie,
      }),
    ).toMatchObject({ body: { profiles: [] } });
  });
});

describe('GET /api/agent-profiles/:id', () => {
  let id: string;
  beforeEach(async () => {
    id = await harness.createdId('Scout');
  });

  it('reads the owner their own new profile, with no benches', async () => {
    expect(
      await harness.request({ method: 'GET', url: `${path}/${id}` }),
    ).toMatchObject({ statusCode: 200, body: { id, benches: [] } });
  });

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

describe('the rules a profile is held to', () => {
  it('answers 409 AGENT_PROFILE_NAME_TAKEN for a name in another case, on create and on rename', async () => {
    await harness.createdId('Scout');
    const otherId = await harness.createdId('Fixer');

    const created = await harness.request({
      method: 'POST',
      url: path,
      payload: { name: 'scout' },
    });
    const renamed = await harness.request({
      method: 'PATCH',
      url: `${path}/${otherId}`,
      payload: { name: 'SCOUT' },
    });

    for (const answer of [created, renamed]) {
      expect(answer).toMatchObject({
        statusCode: 409,
        body: { code: 'AGENT_PROFILE_NAME_TAKEN' },
      });
    }
  });

  it.each([
    { persona: 'a'.repeat(8001) },
    { plugins: ['no-marketplace'] },
    { plugins: ['two@at@signs'] },
    { plugins: Array.from({ length: 51 }, (_, at) => `p${String(at)}@m`) },
    { name: '   ' },
    { plugins: ['rules@market', 'rules@market'] },
  ])('refuses the out-of-bounds field %# with 400', async (field) => {
    const id = await harness.createdId('Scout');

    const created = await harness.request({
      method: 'POST',
      url: path,
      payload: { name: 'Fixer', ...field },
    });
    const edited = await harness.request({
      method: 'PATCH',
      url: `${path}/${id}`,
      payload: field,
    });

    expect(created.statusCode).toBe(400);
    expect(edited.statusCode).toBe(400);
  });

  it('takes a persona of 8,000 characters and 50 plugins', async () => {
    const answer = await harness.request({
      method: 'POST',
      url: path,
      payload: {
        name: 'Scout',
        persona: 'a'.repeat(8000),
        plugins: Array.from({ length: 50 }, (_, at) => `p${String(at)}@m`),
      },
    });

    expect(answer.statusCode).toBe(201);
  });
});

describe('editing and archiving', () => {
  it('edits the name, persona, persona switch and plugins', async () => {
    const id = await harness.createdId('Scout');
    const changes = {
      name: 'Ranger',
      persona: 'Terse.',
      personaEnabled: false,
      plugins: ['rules@market'],
    };

    const answer = await harness.request({
      method: 'PATCH',
      url: `${path}/${id}`,
      payload: changes,
    });

    expect(answer).toMatchObject({ statusCode: 200, body: changes });
  });

  it('archives a profile out of the list and brings it back', async () => {
    const id = await harness.createdId('Scout');

    const archived = await harness.request({
      method: 'POST',
      url: `${path}/${id}/archive`,
    });
    const hidden = await harness.request({ method: 'GET', url: path });
    const asked = await harness.request({
      method: 'GET',
      url: `${path}?archived=true`,
    });
    const restored = await harness.request({
      method: 'POST',
      url: `${path}/${id}/unarchive`,
    });

    expect(archived).toMatchObject({
      statusCode: 200,
      body: { archivedAt: expect.any(String) },
    });
    expect(hidden.body).toEqual({ profiles: [] });
    expect(asked.body).toMatchObject({ profiles: [{ id }] });
    expect(restored.body).toMatchObject({ archivedAt: null });
  });
});

describe('refusals', () => {
  it('answers 404 AGENT_PROFILE_NOT_FOUND for another person’s profile and for none, and changes nothing', async () => {
    const id = await harness.createdId('Scout');
    const attempts = [
      ...AgentProfilesHarness.writesTo(id).map((write) => ({
        ...write,
        cookie: harness.otherCookie,
      })),
      ...AgentProfilesHarness.writesTo(unknownId),
    ];

    for (const attempt of attempts) {
      expect(await harness.request(attempt)).toMatchObject({
        statusCode: 404,
        body: { code: 'AGENT_PROFILE_NOT_FOUND' },
      });
    }
    expect(await harness.request({ method: 'GET', url: path })).toMatchObject({
      body: { profiles: [{ persona: '', archivedAt: null }] },
    });
    expect(harness.published).toHaveLength(1);
  });

  it('answers 401 SIGN_IN_REQUIRED without a person’s session', async () => {
    const attempts = [
      { method: 'GET', url: path },
      { method: 'POST', url: path, payload: { name: 'Scout' } },
      ...AgentProfilesHarness.writesTo(unknownId),
    ] as const;

    for (const attempt of attempts) {
      expect(await harness.request({ ...attempt, cookie: null })).toMatchObject(
        {
          statusCode: 401,
          body: { code: 'SIGN_IN_REQUIRED' },
        },
      );
    }
  });
});

describe('live events', () => {
  it('tells the owner about every write', async () => {
    const id = await harness.createdId('Scout');
    for (const write of AgentProfilesHarness.writesTo(id)) {
      await harness.request(write);
    }

    expect(harness.published).toEqual(
      Array.from({ length: 5 }, () => ({
        type: 'agent-profiles.updated',
        audience: { kind: 'person', userId: harness.ownerId() },
        data: { id },
      })),
    );
  });
});
