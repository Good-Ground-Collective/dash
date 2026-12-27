import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  BenchConfigHarness,
  ciReviewer,
  otherMac,
  studioMac,
} from '#src/benches/__tests__/support/bench-config-harness.ts';
import { defaultWatchLists } from '#src/benches/definitions/bench-config-defaults/bench-config-defaults.ts';

let served: BenchConfigHarness;

beforeEach(async () => {
  served = await BenchConfigHarness.start();
});

afterEach(async () => {
  await served.stop();
});

const noOverrides = { added: [], removed: [], samplingIntervalSeconds: null };

describe('GET /api/benches/settings', () => {
  it('lists the person’s benches and no agents, with no watch list until a bench reports its OS', async () => {
    await served.keyFor(studioMac);
    await served.keyFor(ciReviewer);

    const response = await served.get({
      url: '/api/benches/settings',
      headers: { cookie: served.cookie },
    });

    expect(response).toMatchObject({
      statusCode: 200,
      body: {
        benches: [
          {
            benchId: 'studio-mac',
            name: 'Studio Mac',
            os: null,
            defaults: { watchList: null, samplingIntervalSeconds: 30 },
            overrides: noOverrides,
            effective: { watchList: null, samplingIntervalSeconds: 30 },
          },
        ],
      },
    });
  });

  it('shows the effective list once the bench has reported its OS', async () => {
    const { secret } = await served.keyFor(studioMac);
    await served.pull({ benchId: 'studio-mac', query: '?os=linux', secret });

    const response = await served.get({
      url: '/api/benches/studio-mac/settings',
      headers: { cookie: served.cookie },
    });

    expect(response.body).toMatchObject({
      os: 'linux',
      defaults: { watchList: defaultWatchLists.linux },
      effective: { watchList: defaultWatchLists.linux },
    });
  });

  it('answers 401 without a session and to an API key', async () => {
    const { secret } = await served.keyFor(studioMac);

    const withoutSession = await served.get({
      url: '/api/benches/settings',
      headers: {},
    });
    const withKey = await served.get({
      url: '/api/benches/studio-mac/settings',
      headers: { authorization: `Bearer ${secret}` },
    });

    expect([withoutSession.statusCode, withKey.statusCode]).toEqual([401, 401]);
  });
});

describe('GET /api/benches/settings without an active workspace', () => {
  it('answers 409 to someone who is not in their active workspace', async () => {
    await served.keyFor(studioMac);
    served.accounts.tables.workspaceMember.splice(0);

    const response = await served.get({
      url: '/api/benches/settings',
      headers: { cookie: served.cookie },
    });

    expect(response).toMatchObject({
      statusCode: 409,
      body: { code: 'NO_ACTIVE_WORKSPACE' },
    });
  });
});

describe('PUT /api/benches/:benchId/settings', () => {
  it('stores what the person changed, and a reset puts the bench back on the defaults', async () => {
    const { secret } = await served.keyFor(studioMac);
    await served.pull({ benchId: 'studio-mac', secret });
    const url = '/api/benches/studio-mac/settings';
    const headers = { cookie: served.cookie };

    const changed = await served.put({
      url,
      headers,
      body: {
        added: ['htop', 'htop'],
        removed: ['docker'],
        samplingIntervalSeconds: 120,
      },
    });
    const reset = await served.put({ url, headers, body: noOverrides });

    expect(changed.body).toMatchObject({
      overrides: {
        added: ['htop'],
        removed: ['docker'],
        samplingIntervalSeconds: 120,
      },
      effective: {
        watchList: [
          ...defaultWatchLists.darwin.filter((name) => name !== 'docker'),
          'htop',
        ],
        samplingIntervalSeconds: 120,
      },
    });
    expect(reset.body).toMatchObject({
      overrides: noOverrides,
      effective: {
        watchList: defaultWatchLists.darwin,
        samplingIntervalSeconds: 30,
      },
    });
  });
});

describe('PUT /api/benches/:benchId/settings overrides', () => {
  it('keeps the overrides of a bench that has not reported its OS, and its OS when they change', async () => {
    const { secret } = await served.keyFor(studioMac);
    const url = '/api/benches/studio-mac/settings';

    const before = await served.put({
      url,
      headers: { cookie: served.cookie },
      body: { ...noOverrides, added: ['htop'] },
    });
    const pulled = await served.pull({ benchId: 'studio-mac', secret });
    const after = await served.put({
      url,
      headers: { cookie: served.cookie },
      body: { ...noOverrides, added: ['htop', 'btop'] },
    });

    expect(before.body).toMatchObject({ os: null });
    expect(pulled.body).toMatchObject({
      payload: { watchList: [...defaultWatchLists.darwin, 'htop'] },
    });
    expect(after.body).toMatchObject({ os: 'darwin' });
  });

  it.each([
    ['a name both added and removed', { added: ['a'], removed: ['a'] }],
    ['an empty name', { added: [''] }],
    ['a name over 256 characters', { added: ['x'.repeat(257)] }],
    ['an interval under 1 second', { samplingIntervalSeconds: 0 }],
    ['an interval over an hour', { samplingIntervalSeconds: 3601 }],
    ['a fractional interval', { samplingIntervalSeconds: 1.5 }],
  ])('answers 400 to %s', async (_label, body) => {
    await served.keyFor(studioMac);

    const response = await served.put({
      url: '/api/benches/studio-mac/settings',
      headers: { cookie: served.cookie },
      body: { ...noOverrides, ...body },
    });

    expect(response.statusCode).toBe(400);
    expect(served.configs.records.size).toBe(0);
  });
});

describe('PUT /api/benches/:benchId/settings access', () => {
  it('answers 404 for an unknown bench and for a bench of another workspace', async () => {
    await served.keyFor(studioMac);
    const stranger = await served.accounts.memberOfAnotherWorkspace();
    await served.keyFor(otherMac);

    const unknown = await served.put({
      url: '/api/benches/nowhere/settings',
      headers: { cookie: served.cookie },
      body: noOverrides,
    });
    const notYours = await served.put({
      url: '/api/benches/studio-mac/settings',
      headers: { cookie: stranger },
      body: { ...noOverrides, added: ['htop'] },
    });
    const notYoursToRead = await served.get({
      url: '/api/benches/studio-mac/settings',
      headers: { cookie: stranger },
    });

    expect([
      unknown.statusCode,
      notYours.statusCode,
      notYoursToRead.statusCode,
    ]).toEqual([404, 404, 404]);
    expect(served.configs.records.size).toBe(0);
  });
});

describe('PUT /api/benches/:benchId/personal', () => {
  it('answers 400 to a flag that is not a boolean', async () => {
    await served.keyFor(studioMac);

    const response = await served.put({
      url: '/api/benches/studio-mac/personal',
      headers: { cookie: served.cookie },
      body: { personal: 'yes' },
    });

    expect(response.statusCode).toBe(400);
  });
});
