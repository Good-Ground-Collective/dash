import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HarnessUpdatesHarness } from '#src/benches/__tests__/support/harness-updates-harness.ts';

let served: HarnessUpdatesHarness;

beforeEach(async () => {
  served = await HarnessUpdatesHarness.start();
});

afterEach(async () => {
  await served.stop();
});

describe('GET /api/benches/:benchId/tooling', () => {
  it('shows what the bench reported in bench.info against the latest versions', async () => {
    served.toolingLatest['bench-daemon'] = '0.4.0';
    served.toolingLatest['flight-rules@flight-rules'] = '3.39.0';
    const authorization = await served.pairForUpdates();
    const reported = await served.reportInfo({
      authorization,
      payload: {
        plugins: [{ id: 'flight-rules@flight-rules', version: '3.39.0' }],
        dashHooksVersion: '1.4.2',
      },
    });

    const response = await served.tooling();

    expect(reported.statusCode).toBe(200);
    expect(response).toMatchObject({
      statusCode: 200,
      body: {
        benchId: 'studio-mac',
        behind: true,
        daemon: {
          installedVersion: '0.3.0',
          latestVersion: '0.4.0',
          behind: true,
        },
        plugins: [
          {
            id: 'flight-rules@flight-rules',
            installedVersion: '3.39.0',
            latestVersion: '3.39.0',
            behind: false,
          },
          { id: 'dash-heartbeats@dash', installedVersion: null, behind: null },
        ],
        dashHooksVersion: '1.4.2',
      },
    });
  });
});

describe('GET /api/benches/:benchId/tooling access', () => {
  it('answers 401 without a session', async () => {
    await served.pairForUpdates();

    const response = await served.send({
      method: 'GET',
      url: '/api/benches/studio-mac/tooling',
      headers: {},
    });

    expect(response.statusCode).toBe(401);
  });

  it('answers 401 to a bench key', async () => {
    const authorization = await served.pairForUpdates();

    const response = await served.send({
      method: 'GET',
      url: '/api/benches/studio-mac/tooling',
      headers: { authorization },
    });

    expect(response.statusCode).toBe(401);
  });

  it('answers 404 for a bench of another workspace', async () => {
    await served.pairForUpdates();
    const stranger = await served.accounts.memberOfAnotherWorkspace();

    const response = await served.send({
      method: 'GET',
      url: '/api/benches/studio-mac/tooling',
      headers: { cookie: stranger },
    });

    expect(response.statusCode).toBe(404);
  });

  it('answers 404 for an unknown bench', async () => {
    await served.pairForUpdates();

    const response = await served.send({
      method: 'GET',
      url: '/api/benches/other-bench/tooling',
    });

    expect(response.statusCode).toBe(404);
  });
});
