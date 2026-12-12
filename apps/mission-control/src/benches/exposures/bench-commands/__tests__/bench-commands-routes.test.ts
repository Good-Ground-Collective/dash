import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HarnessUpdatesHarness } from '#src/benches/__tests__/support/harness-updates-harness.ts';

let served: HarnessUpdatesHarness;

const unknownCommand = '4d2f3f9e-0000-4000-8000-000000000000';

beforeEach(async () => {
  served = await HarnessUpdatesHarness.start();
});

afterEach(async () => {
  await served.stop();
});

describe('GET /api/benches/:benchId/commands refusals', () => {
  it('refuses a bench key that was not paired with the harness update permission', async () => {
    const authorization = await served.pairStudioMac({
      harnessUpdate: false,
      harnesses: [{ id: 'claude-code', version: '2.1.0' }],
    });

    const response = await served.fetchCommands({ authorization });

    expect(response.statusCode).toBe(403);
  });

  it('refuses a request without a key', async () => {
    await served.pairForUpdates();

    const response = await served.send({
      method: 'GET',
      url: '/api/benches/studio-mac/commands',
      headers: {},
    });

    expect(response.statusCode).toBe(401);
  });

  it('refuses a key asking for another bench’s commands', async () => {
    const authorization = await served.pairForUpdates();

    const response = await served.fetchCommands({
      authorization,
      benchId: 'other-mac',
    });

    expect(response).toMatchObject({
      statusCode: 403,
      body: { code: 'BENCH_MISMATCH' },
    });
  });
});

describe('GET /api/benches/:benchId/commands handing over', () => {
  it('answers no commands when none were asked for', async () => {
    const authorization = await served.pairForUpdates();

    const response = await served.fetchCommands({ authorization });

    expect(response).toMatchObject({ statusCode: 200, body: { commands: [] } });
  });

  it('hands over each pending update as a harness id and nothing else', async () => {
    const authorization = await served.pairForUpdates();
    const commandId = await served.requestUpdate('claude-code');

    const response = await served.fetchCommands({ authorization });

    expect(response.body).toMatchObject({
      commands: [
        {
          kind: 'bench.command',
          schemaVersion: '1.0',
          payload: { commandId, harnessId: 'claude-code' },
        },
      ],
    });
    expect(JSON.stringify(response.body)).not.toMatch(
      /"(command|commandLine|args)"/u,
    );
  });

  it('hands the same update over again until its result is reported, as running', async () => {
    const authorization = await served.pairForUpdates();
    await served.requestUpdate('claude-code');

    await served.fetchCommands({ authorization });
    const again = await served.fetchCommands({ authorization });
    const matrix = await served.harnessMatrix();

    expect(again.body['commands']).toHaveLength(1);
    expect(matrix.body).toMatchObject({
      harnesses: [{ latestCommand: { status: 'running' } }, {}],
    });
  });
});

describe('POST /api/benches/:benchId/commands/results', () => {
  it('ends the update and sets the harness version in the bench state', async () => {
    const authorization = await served.pairForUpdates();
    const commandId = await served.requestUpdate('claude-code');

    const response = await served.postResult({
      authorization,
      message: HarnessUpdatesHarness.result({
        commandId,
        payload: { versionAfter: '2.2.0' },
      }),
    });
    const benches = await served.send({ method: 'GET', url: '/api/benches' });

    expect(response).toMatchObject({
      statusCode: 200,
      body: { commandId, status: 'succeeded', versionAfter: '2.2.0' },
    });
    expect(benches.body).toMatchObject({
      benches: [
        {
          harnesses: {
            harnesses: expect.arrayContaining([
              { id: 'claude-code', version: '2.2.0' },
              { id: 'codex', version: '0.40.0' },
            ]),
          },
        },
      ],
    });
  });

  it('records a deferred update without changing any version', async () => {
    const authorization = await served.pairForUpdates();
    const commandId = await served.requestUpdate('claude-code');

    const response = await served.postResult({
      authorization,
      message: HarnessUpdatesHarness.result({
        commandId,
        payload: {
          outcome: 'deferred',
          exitStatus: undefined,
          outputTail: 'Still busy after 30 minutes',
        },
      }),
    });
    const matrix = await served.harnessMatrix();

    expect(response).toMatchObject({
      body: { status: 'deferred', exitStatus: null },
    });
    expect(matrix.body).toMatchObject({
      harnesses: [{ installedVersion: '2.1.0' }, {}],
    });
  });
});

describe('POST /api/benches/:benchId/commands/results for actions', () => {
  it.each(['bench-daemon', 'claude-plugins'])(
    'ends a %s update without writing its version into the harness list',
    async (action) => {
      const authorization = await served.pairForUpdates();
      const commandId = await served.requestUpdate(action);

      const response = await served.postResult({
        authorization,
        message: HarnessUpdatesHarness.result({
          commandId,
          harnessId: action,
          payload: { versionAfter: '0.3.0' },
        }),
      });
      const benches = await served.send({ method: 'GET', url: '/api/benches' });

      expect(response).toMatchObject({
        statusCode: 200,
        body: { commandId, status: 'succeeded', versionAfter: '0.3.0' },
      });
      expect(benches.body).toMatchObject({
        benches: [
          {
            harnesses: {
              harnesses: [
                { id: 'claude-code', version: '2.1.0' },
                { id: 'codex', version: '0.40.0' },
              ],
            },
          },
        ],
      });
    },
  );
});

describe('POST /api/benches/:benchId/commands/results failures', () => {
  it('records a failed update with its output and strips NUL characters from it', async () => {
    const authorization = await served.pairForUpdates();
    const commandId = await served.requestUpdate('claude-code');

    const response = await served.postResult({
      authorization,
      message: HarnessUpdatesHarness.result({
        commandId,
        payload: {
          outcome: 'failed',
          exitStatus: 1,
          outputTail: 'npm\u0000 ERR',
        },
      }),
    });

    expect(response).toMatchObject({
      body: { status: 'failed', exitStatus: 1, outputTail: 'npm ERR' },
    });
  });
});

describe('POST /api/benches/:benchId/commands/results refusals', () => {
  it('refuses a result for an update that was never asked for', async () => {
    const authorization = await served.pairForUpdates();

    const response = await served.postResult({
      authorization,
      message: HarnessUpdatesHarness.result({ commandId: unknownCommand }),
    });

    expect(response.statusCode).toBe(404);
  });

  it('refuses a result that names another harness than the update', async () => {
    const authorization = await served.pairForUpdates();
    const commandId = await served.requestUpdate('claude-code');

    const response = await served.postResult({
      authorization,
      message: HarnessUpdatesHarness.result({ commandId, harnessId: 'codex' }),
    });

    expect(response.statusCode).toBe(404);
  });

  it('refuses a second result for an update that already ended', async () => {
    const authorization = await served.pairForUpdates();
    const commandId = await served.requestUpdate('claude-code');
    const message = HarnessUpdatesHarness.result({ commandId });

    const first = await served.postResult({ authorization, message });
    const repeated = await served.postResult({ authorization, message });

    expect([first.statusCode, repeated.statusCode]).toEqual([200, 404]);
  });

  it('refuses a key without the permission, and leaves versions alone', async () => {
    const authorization = await served.pairStudioMac({
      harnessUpdate: false,
      harnesses: [{ id: 'claude-code', version: '2.1.0' }],
    });

    const response = await served.postResult({
      authorization,
      message: HarnessUpdatesHarness.result({
        commandId: unknownCommand,
        payload: { versionAfter: '9.9.9' },
      }),
    });
    const benches = await served.send({ method: 'GET', url: '/api/benches' });

    expect(response.statusCode).toBe(403);
    expect(benches.body).toMatchObject({
      benches: [
        { harnesses: { harnesses: [{ id: 'claude-code', version: '2.1.0' }] } },
      ],
    });
  });

  it('refuses a message without an outcome', async () => {
    const authorization = await served.pairForUpdates();
    const commandId = await served.requestUpdate('claude-code');
    const message = HarnessUpdatesHarness.result({ commandId });

    const response = await served.send({
      method: 'POST',
      url: '/api/benches/studio-mac/commands/results',
      headers: { authorization },
      body: { ...message, payload: { ...message.payload, outcome: undefined } },
    });

    expect(response.statusCode).toBe(400);
  });
});
