import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  BenchConfigHarness,
  ciReviewer,
  otherMac,
  studioMac,
} from '#src/benches/__tests__/support/bench-config-harness.ts';
import {
  defaultSamplingIntervalSeconds,
  defaultWatchLists,
} from '#src/benches/definitions/bench-config-defaults/bench-config-defaults.ts';

let served: BenchConfigHarness;
let secret: string;

beforeEach(async () => {
  served = await BenchConfigHarness.start();
  ({ secret } = await served.keyFor(studioMac));
});

afterEach(async () => {
  await served.stop();
});

describe('GET /api/benches/:benchId/config', () => {
  it.each(['darwin', 'linux'] as const)(
    'gives a bench with no overrides the %s defaults',
    async (os) => {
      const response = await served.pull({
        benchId: 'studio-mac',
        query: `?os=${os}`,
        secret,
      });

      expect(response).toMatchObject({
        statusCode: 200,
        body: {
          schemaVersion: '1.0',
          kind: 'bench.config',
          payload: {
            watchList: defaultWatchLists[os],
            samplingIntervalSeconds: defaultSamplingIntervalSeconds,
          },
        },
      });
    },
  );

  it('applies what the owner changed, and the key needs no scope beyond being the bench’s', async () => {
    const scopeless = await served.keyFor({
      ...otherMac,
      scopes: ['telemetry:write'],
    });
    await served.put({
      url: '/api/benches/other-mac/settings',
      headers: { cookie: served.cookie },
      body: {
        added: ['ollama-runner'],
        removed: ['codex'],
        samplingIntervalSeconds: 10,
      },
    });

    const response = await served.pull({
      benchId: 'other-mac',
      secret: scopeless.secret,
    });

    expect(response.body).toMatchObject({
      payload: {
        watchList: [
          ...defaultWatchLists.darwin.filter((name) => name !== 'codex'),
          'ollama-runner',
        ],
        samplingIntervalSeconds: 10,
      },
    });
  });
});

describe('GET /api/benches/:benchId/config access', () => {
  it('answers 403 to another bench’s key and to an agent’s key', async () => {
    const other = await served.keyFor(otherMac);
    const agent = await served.keyFor(ciReviewer);

    const asOtherBench = await served.pull({
      benchId: 'studio-mac',
      secret: other.secret,
    });
    const asAgent = await served.pull({
      benchId: 'studio-mac',
      secret: agent.secret,
    });

    expect([asOtherBench, asAgent]).toMatchObject([
      { statusCode: 403, body: { code: 'BENCH_CONFIG_FORBIDDEN' } },
      { statusCode: 403, body: { code: 'BENCH_CONFIG_FORBIDDEN' } },
    ]);
    expect(served.configs.records.size).toBe(0);
  });

  it('answers 401 without a key and to a person’s session', async () => {
    const withoutKey = await served.pull({ benchId: 'studio-mac' });
    const asPerson = await served.pull({
      benchId: 'studio-mac',
      headers: { cookie: served.cookie },
    });

    expect([withoutKey.statusCode, asPerson.statusCode]).toEqual([401, 401]);
  });

  it.each(['', '?os=windows', '?os=Darwin', '?os='])(
    'answers 400 to the query %j',
    async (query) => {
      const response = await served.pull({
        benchId: 'studio-mac',
        query,
        secret,
      });

      expect(response.statusCode).toBe(400);
    },
  );
});

describe('GET /api/benches/:benchId/config caching', () => {
  it('answers 304 with no body to the ETag it gave, until the config changes', async () => {
    const first = await served.pull({ benchId: 'studio-mac', secret });
    const etag = first.etag ?? '';

    const unchanged = await served.pull({
      benchId: 'studio-mac',
      secret,
      headers: { 'if-none-match': etag },
    });
    await served.put({
      url: '/api/benches/studio-mac/settings',
      headers: { cookie: served.cookie },
      body: { added: ['htop'], removed: [], samplingIntervalSeconds: null },
    });
    const changed = await served.pull({
      benchId: 'studio-mac',
      secret,
      headers: { 'if-none-match': etag },
    });

    expect(etag).not.toBe('');
    expect(unchanged).toMatchObject({ statusCode: 304, body: null, etag });
    expect(changed.statusCode).toBe(200);
    expect(changed.etag).not.toBe(etag);
  });

  it('gives a different ETag for another OS, and the same one for the same config', async () => {
    const darwin = await served.pull({ benchId: 'studio-mac', secret });
    const again = await served.pull({ benchId: 'studio-mac', secret });
    const linux = await served.pull({
      benchId: 'studio-mac',
      query: '?os=linux',
      secret,
    });

    expect(again.etag).toBe(darwin.etag);
    expect(linux.etag).not.toBe(darwin.etag);
  });

  it('writes the bench’s OS only when it changes', async () => {
    await served.pull({ benchId: 'studio-mac', secret });
    await served.pull({ benchId: 'studio-mac', secret });
    await served.pull({ benchId: 'studio-mac', secret });
    expect(served.configs.osWrites).toBe(1);

    await served.pull({ benchId: 'studio-mac', query: '?os=linux', secret });

    expect(served.configs.osWrites).toBe(2);
  });
});
