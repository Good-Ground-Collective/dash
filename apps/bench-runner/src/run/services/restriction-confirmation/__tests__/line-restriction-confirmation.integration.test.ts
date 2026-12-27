import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fixedNow,
  StartLines,
} from '#src/protocol/__tests__/support/start-lines.ts';
import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
import { ScriptedQuery } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import { TaskHarness } from '#src/run/services/task-run/__tests__/support/task-harness.ts';

const cancelText = '{"type":"cancel","reason":"owner"}';
const fixtures = new SdkFixtures();
const starts = new StartLines();
const readyText = JSON.stringify({
  type: 'ready',
  protocol: 1,
  runnerVersion: runnerConfig.runnerVersion,
  sdkVersion: runnerConfig.sdkVersion,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(new Date(fixedNow));
});

afterEach(() => {
  vi.useRealTimers();
});

const restriction = {
  disablePlugins: ['noise@acme'],
  onlyMcpServers: {
    'plugin:dash-heartbeats:dash': {
      command: 'mcp.sh',
      args: [],
      env: {},
      alwaysLoad: true,
    },
  },
};
const confirmation = JSON.stringify({
  type: 'restriction.applied',
  disabledPlugins: ['noise@acme'],
  mcpServers: ['plugin:dash-heartbeats:dash'],
});
const restrictedReady = readyText.replace('"protocol":1', '"protocol":2');

describe('LineRestrictionConfirmation in a run', () => {
  it.each([
    ['research', {}],
    ['a chat', { kind: 'chat', idleTimeoutMs: 1 }],
    [
      'a resumed chat',
      { kind: 'chat', idleTimeoutMs: 1, resumeSessionId: 'session-1' },
    ],
  ])(
    'confirms the restriction of %s once query() has it, ahead of the session',
    async (_name, overrides) => {
      const query = new ScriptedQuery({
        steps: [{ yield: fixtures.init({ sessionId: 's-9', model: 'm' }) }],
      });
      let written: string[] = [];
      const call = query.query;
      let harness: TaskHarness | null = null;
      Object.assign(query, {
        query: (params: Parameters<typeof call>[0]) => {
          written = harness?.stdoutLines ?? [];
          return call(params);
        },
      });
      harness = new TaskHarness({ query });
      harness.send(starts.text({ protocol: 2, restriction, ...overrides }));

      await harness.run();

      expect(written).toEqual([restrictedReady]);
      expect(query.calls[0]?.options.strictMcpConfig).toBe(true);
      expect(harness.stdoutLines.slice(0, 2)).toEqual([
        restrictedReady,
        confirmation,
      ]);
      expect(harness.lineTypes).toContain('session');
    },
  );
});

describe('LineRestrictionConfirmation in a run that confirms nothing', () => {
  it('confirms nothing for a run with no restriction', async () => {
    const { harness } = TaskHarness.create([
      { yield: fixtures.success({ result: 'ok' }) },
    ]);
    harness.send(starts.text());

    await harness.run();

    expect(harness.lineTypes).not.toContain('restriction.applied');
  });

  it('confirms nothing when the claude is too old to start', async () => {
    const harness = new TaskHarness({
      query: new ScriptedQuery({ steps: [] }),
      versionCheck: {
        assertSupported: () => Promise.reject(new Error('claude is too old')),
      },
    });
    harness.send(starts.text({ protocol: 2, restriction }));

    await harness.run();

    expect(harness.lineTypes).toEqual(['ready', 'result']);
  });

  it('confirms nothing for a run cancelled before the query', async () => {
    const checked = Promise.withResolvers<undefined>();
    const query = new ScriptedQuery({ steps: [] });
    const harness = new TaskHarness({
      query,
      versionCheck: { assertSupported: () => checked.promise },
    });
    harness.send(starts.text({ protocol: 2, restriction }));
    const running = harness.run();
    await harness.untilLines(1);
    harness.send(cancelText);
    await harness.untilLines(2);
    checked.resolve(undefined);

    await running;

    expect(harness.lineTypes).toEqual(['ready', 'result']);
    expect(query.calls).toEqual([]);
  });
});
