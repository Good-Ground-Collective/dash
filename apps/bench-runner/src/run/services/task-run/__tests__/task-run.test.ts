import { AskRedirectReason } from '@good-ground-collective/dash-hooks/task-runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StartLines } from '#src/protocol/__tests__/support/start-lines.ts';
import { NotAPluginFolderError } from '#src/run/errors.ts';
import { exitCodes } from '#src/run/definitions/exit-codes/exit-codes.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
import { RecordingAnswerPublisher } from '#src/run/services/task-run/__tests__/support/recording-answer-publisher.ts';
import { ScriptedQuery } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import { TaskHarness } from '#src/run/services/task-run/__tests__/support/task-harness.ts';

const fixtures = new SdkFixtures();
const starts = new StartLines();
const boxed = { pluginPaths: ['/opt/dash/plugins/dash'] };
const bypassing = fixtures.init({ permissionMode: 'bypassPermissions' });
const runs = [
  ['research', {}],
  ['a chat', { kind: 'chat', idleTimeoutMs: 1 }],
  [
    'a resumed chat',
    { kind: 'chat', idleTimeoutMs: 1, resumeSessionId: 'session-1' },
  ],
] as const;

beforeEach(() => {
  vi.spyOn(process, 'getuid').mockReturnValue(1000);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a start line with a malformed box', () => {
  it.each([
    ['null', null],
    ['no plugin paths', {}],
    ['a relative path', { pluginPaths: ['plugins/dash'] }],
    ['17 paths', { pluginPaths: Array.from({ length: 17 }, () => '/p') }],
    ['an unknown key', { pluginPaths: [], network: 'host' }],
    ['paths that are not a list', { pluginPaths: '/opt/dash' }],
  ])('is bad input and runs nothing for %s', async (_name, box) => {
    const { query, harness } = TaskHarness.create([]);
    harness.send(JSON.stringify({ ...JSON.parse(starts.text()), boxed: box }));

    await expect(harness.run()).resolves.toBe(exitCodes.badInput);

    expect(harness.stderrText).toContain('Invalid start line');
    expect(harness.stderrText).toContain('boxed');
    expect(harness.stdoutLines).toEqual([]);
    expect(query.calls).toEqual([]);
  });
});

describe('a boxed run as root', () => {
  const rootHarness = () => {
    vi.spyOn(process, 'getuid').mockReturnValue(0);
    const assertSupported = vi.fn(() => Promise.resolve());
    const query = new ScriptedQuery({
      steps: [{ yield: fixtures.success({ result: 'ok' }) }],
    });
    const harness = new TaskHarness({
      query,
      versionCheck: { assertSupported },
    });
    return { query, harness, assertSupported };
  };

  it.each(runs)(
    'fails %s before any claude is run',
    async (_name, overrides) => {
      const { query, harness, assertSupported } = rootHarness();
      harness.send(starts.text({ boxed, ...overrides }));

      await expect(harness.run()).resolves.toBe(exitCodes.failed);

      expect(harness.result).toMatchObject({
        outcome: 'failed',
        failureCode: 'runner_error',
        errors: [expect.stringContaining('boxed runs must not run as root')],
      });
      expect(assertSupported).not.toHaveBeenCalled();
      expect(query.calls).toEqual([]);
    },
  );

  it('leaves a run on the bench machine alone', async () => {
    const { query, harness } = rootHarness();
    harness.send(starts.text());

    await expect(harness.run()).resolves.toBe(exitCodes.done);

    expect(query.calls).toHaveLength(1);
  });
});

describe('a boxed run Claude Code did not start in bypass mode', () => {
  it.each(runs)('fails %s after its session line', async (_name, overrides) => {
    const { harness } = TaskHarness.create([
      { yield: fixtures.init({ permissionMode: 'default' }) },
      { yield: fixtures.success({ result: 'ok' }) },
    ]);
    harness.send(starts.text({ boxed, ...overrides }));

    await expect(harness.run()).resolves.toBe(exitCodes.failed);

    expect(harness.lineTypes.slice(-2)).toEqual(['session', 'result']);
    expect(harness.result).toMatchObject({
      sessionId: 'session-1',
      outcome: 'failed',
      failureCode: 'runner_error',
      errors: [
        expect.stringContaining(
          'did not start in bypassPermissions mode, it reported default mode',
        ),
      ],
    });
  });

  it.each(runs)(
    'lets the mode of %s change after the first init',
    async (_name, overrides) => {
      const { harness } = TaskHarness.create([
        { yield: bypassing },
        { yield: fixtures.init({ permissionMode: 'plan' }) },
        { yield: fixtures.success({ result: 'ok' }) },
      ]);
      harness.send(starts.text({ boxed, ...overrides }));

      await harness.run();

      expect(harness.lineTypes).toContain('session');
      expect(harness.result.errors).not.toContainEqual(
        expect.stringContaining('bypassPermissions'),
      );
    },
  );

  it('is not a concern on the bench machine', async () => {
    const { harness } = TaskHarness.create([
      { yield: fixtures.init({ permissionMode: 'default' }) },
      { yield: fixtures.success({ result: 'ok' }) },
    ]);
    harness.send(starts.text());

    await expect(harness.run()).resolves.toBe(exitCodes.done);
  });
});

describe('a boxed run', () => {
  it('still sends AskUserQuestion to ask_human', async () => {
    const query = new ScriptedQuery({
      steps: [
        { yield: bypassing },
        { call: { toolName: 'AskUserQuestion', input: {} } },
        { yield: fixtures.success({ result: 'ok' }) },
      ],
    });
    const harness = new TaskHarness({
      query,
      mailboxRoot: '/nowhere/mailbox',
      answerPublisher: new RecordingAnswerPublisher(),
    });
    harness.send(starts.text({ boxed }));

    await harness.run();

    expect(query.decisions).toEqual([
      { behavior: 'deny', message: AskRedirectReason.text() },
    ]);
  });

  it('reports a plugin path that is not there', async () => {
    const pluginError = {
      plugin: 'inline[1]',
      type: 'path-not-found',
      message: 'Path not found: /opt/dash/plugins/gone',
    };
    const { harness } = TaskHarness.create([
      {
        yield: fixtures.init({
          permissionMode: 'bypassPermissions',
          pluginErrors: [pluginError],
        }),
      },
    ]);
    harness.send(starts.text({ boxed }));

    await harness.run();

    expect(harness.stdoutLines[1]).toContain(
      '"pluginErrors":[{"plugin":"inline[1]","message":"Path not found: /opt/dash/plugins/gone"}]',
    );
    expect(harness.result).toMatchObject({
      failureCode: 'plugin_error',
      errors: [
        'Plugin inline[1] failed to load: Path not found: /opt/dash/plugins/gone',
        'The agent ended without a result',
      ],
    });
  });
});

describe('a restricted run in a box', () => {
  it.each(runs)(
    'confirms exactly what the daemon asked %s to turn off',
    async (_name, overrides) => {
      const { query, harness } = TaskHarness.create([{ yield: bypassing }]);
      const restriction = {
        disablePlugins: ['noise@acme'],
        onlyMcpServers: {},
      };
      harness.send(
        starts.text({ protocol: 2, restriction, boxed, ...overrides }),
      );

      await harness.run();

      expect(query.calls[0]?.options.settings).toEqual({
        enabledPlugins: {
          'noise@acme': false,
          'dash-heartbeats@inline': true,
        },
        disableClaudeAiConnectors: true,
      });
      expect(harness.stdoutLines[1]).toBe(
        JSON.stringify({
          type: 'restriction.applied',
          disabledPlugins: ['noise@acme'],
          mcpServers: [],
        }),
      );
    },
  );
});

describe('a boxed run given a path that is not one plugin', () => {
  it.each(runs)('fails %s before any query', async (_name, overrides) => {
    const query = new ScriptedQuery({
      steps: [{ yield: fixtures.success({ result: 'ok' }) }],
    });
    const assertSingle = vi.fn((paths: string[]) =>
      Promise.reject(new NotAPluginFolderError(paths[0] ?? '')),
    );
    const harness = new TaskHarness({
      query,
      pluginFolders: { assertSingle },
    });
    harness.send(starts.text({ boxed, ...overrides }));

    await expect(harness.run()).resolves.toBe(exitCodes.failed);

    expect(assertSingle).toHaveBeenCalledWith(boxed.pluginPaths);
    expect(harness.result).toMatchObject({
      errors: [expect.stringContaining('is not the folder of one plugin')],
    });
    expect(query.calls).toEqual([]);
  });
});
