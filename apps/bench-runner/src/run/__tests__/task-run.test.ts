import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runnerConfig } from '#src/config/runner-config.ts';
import { resultLineSchema } from '#src/protocol/result-line.schema.ts';
import { ExecClaudeVersion } from '#src/run/claude-version.ts';
import { SdkFixtures } from '#src/run/__tests__/support/sdk-fixtures.ts';
import { ScriptedQuery } from '#src/run/__tests__/support/scripted-query.ts';
import {
  StartLines,
  TaskHarness,
  fixedNow,
} from '#src/run/__tests__/support/task-harness.ts';

const fixtures = new SdkFixtures();
const starts = new StartLines();
const cancelText = '{"type":"cancel","reason":"owner"}';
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

describe('AgentTaskRun success', () => {
  it('prints ready, session and one result', async () => {
    const { harness } = TaskHarness.create([
      { yield: fixtures.init({ sessionId: 's-9', model: 'claude-x' }) },
      { yield: fixtures.success({ result: 'The answer.' }) },
    ]);
    harness.send(starts.text());

    const code = await harness.run();

    expect(code).toBe(0);
    expect(harness.stdoutLines).toEqual([
      readyText,
      JSON.stringify({
        type: 'session',
        sessionId: 's-9',
        model: 'claude-x',
        pluginErrors: [],
      }),
      JSON.stringify({
        type: 'result',
        sessionId: 'session-1',
        durationMs: 1234,
        costUsd: 0.25,
        numTurns: 3,
        outcome: 'done',
        answer: 'The answer.',
        errors: [],
      }),
    ]);
  });

  it('truncates the answer to 64 KiB without splitting a character', async () => {
    const answer = `${'a'.repeat(65_535)}${'é'.repeat(10)}`;
    const { harness } = TaskHarness.create([
      { yield: fixtures.success({ result: answer }) },
    ]);
    harness.send(starts.text());
    await harness.run();

    const result = resultLineSchema.parse(
      JSON.parse(harness.stdoutLines.at(-1) ?? ''),
    );
    expect(result.answer).toBe('a'.repeat(65_535));
  });
});

describe('AgentTaskRun query options', () => {
  it('passes the bench settings, the executable and the directory', async () => {
    const { query, harness } = TaskHarness.create([
      { yield: fixtures.success({ result: 'ok' }) },
    ]);
    harness.send(
      starts.text({
        model: 'claude-x',
        earlier: [{ question: 'Before?', answer: 'Earlier answer' }],
      }),
    );
    await harness.run();

    const call = query.calls[0];
    expect(call?.prompt).toContain('How does the lease work?');
    expect(call?.prompt).toContain('Earlier answer');
    expect(call?.options).toMatchObject({
      settingSources: ['user', 'project', 'local'],
      permissionMode: 'default',
      pathToClaudeCodeExecutable: '/usr/local/bin/claude',
      cwd: '/work/task-1',
      model: 'claude-x',
      systemPrompt: { type: 'preset', preset: 'claude_code' },
    });
    expect(call?.options.systemPrompt).toHaveProperty('append');
    expect(call?.options).not.toHaveProperty('env');
  });

  it('denies a tool call with a message', async () => {
    const { query, harness } = TaskHarness.create([
      { yield: fixtures.success({ result: 'ok' }) },
    ]);
    harness.send(starts.text());
    await harness.run();

    const decision = await query.calls[0]?.options.canUseTool?.(
      'Bash',
      {},
      {
        signal: new AbortController().signal,
        toolUseID: 'tool-1',
        requestId: 'r',
      },
    );
    expect(decision).toEqual({
      behavior: 'deny',
      message: 'This call is not permitted for this task.',
    });
  });
});

describe('AgentTaskRun failure', () => {
  it('reports an SDK error as failed with its errors', async () => {
    const { harness } = TaskHarness.create([
      { yield: fixtures.init({}) },
      { yield: fixtures.failure({ errors: ['boom', 'bang'] }) },
    ]);
    harness.send(starts.text());

    const code = await harness.run();

    expect(code).toBe(1);
    expect(harness.stdoutLines.at(-1)).toBe(
      JSON.stringify({
        type: 'result',
        sessionId: 'session-1',
        durationMs: 99,
        costUsd: 0.5,
        numTurns: 2,
        outcome: 'failed',
        failureCode: 'runner_error',
        errors: ['boom', 'bang'],
      }),
    );
  });

  it('passes plugin errors on and names the plugin when the run then fails', async () => {
    const pluginErrors = [
      { plugin: 'dash-heartbeats@dash', type: 'generic-error', message: 'bad' },
    ];
    const { harness } = TaskHarness.create([
      { yield: fixtures.init({ pluginErrors }) },
      { yield: fixtures.failure({ errors: ['boom'] }) },
    ]);
    harness.send(starts.text());

    const code = await harness.run();

    expect(code).toBe(1);
    expect(harness.stdoutLines[1]).toBe(
      JSON.stringify({
        type: 'session',
        sessionId: 'session-1',
        model: 'claude-test',
        pluginErrors: [{ plugin: 'dash-heartbeats@dash', message: 'bad' }],
      }),
    );
    expect(harness.stdoutLines[2]).toContain('"failureCode":"plugin_error"');
    expect(harness.stdoutLines[2]).toContain(
      '"errors":["Plugin dash-heartbeats@dash failed to load: bad","boom"]',
    );
  });
});

describe('AgentTaskRun query failure', () => {
  it('fails when the query throws', async () => {
    const { harness } = TaskHarness.create([{ throw: 'network down' }]);
    harness.send(starts.text());

    const code = await harness.run();

    expect(code).toBe(1);
    expect(harness.stdoutLines).toEqual([
      readyText,
      JSON.stringify({
        type: 'result',
        durationMs: 0,
        outcome: 'failed',
        failureCode: 'runner_error',
        errors: ['network down'],
      }),
    ]);
  });

  it('fails when the stream ends without a result', async () => {
    const { harness } = TaskHarness.create([{ yield: fixtures.init({}) }]);
    harness.send(starts.text());

    const code = await harness.run();

    expect(code).toBe(1);
    expect(harness.stdoutLines.at(-1)).toContain(
      '"errors":["The agent ended without a result"]',
    );
  });
});

describe('AgentTaskRun stopping', () => {
  it('cancels on a cancel line with exit 3', async () => {
    const { harness } = TaskHarness.create([
      { yield: fixtures.init({}) },
      { hang: true },
    ]);
    harness.send(starts.text());
    const done = harness.run();
    await harness.untilLines(2);

    harness.send(cancelText);

    expect(await done).toBe(3);
    expect(harness.stdoutLines.at(-1)).toBe(
      JSON.stringify({
        type: 'result',
        sessionId: 'session-1',
        durationMs: 0,
        outcome: 'cancelled',
        errors: [],
      }),
    );
  });

  it('times out at the time limit with exit 3', async () => {
    const { harness } = TaskHarness.create([{ hang: true }]);
    harness.send(starts.text({ timeLimitMs: 5000 }));
    const done = harness.run();
    await harness.untilLines(1);

    await vi.advanceTimersByTimeAsync(5000);

    expect(await done).toBe(3);
    expect(harness.stdoutLines.at(-1)).toBe(
      JSON.stringify({
        type: 'result',
        durationMs: 5000,
        outcome: 'timed_out',
        errors: [],
      }),
    );
  });

  it('times out at the deadline when it comes before the time limit', async () => {
    const { harness } = TaskHarness.create([{ hang: true }]);
    harness.send(starts.text({ deadline: '2026-01-01T00:00:02.000Z' }));
    const done = harness.run();
    await harness.untilLines(1);

    await vi.advanceTimersByTimeAsync(2000);

    expect(await done).toBe(3);
    expect(harness.stdoutLines.at(-1)).toBe(
      JSON.stringify({
        type: 'result',
        durationMs: 2000,
        outcome: 'timed_out',
        errors: [],
      }),
    );
  });
});

describe('AgentTaskRun input and toolchain', () => {
  it('fails before the query starts when claude is older than the SDK minimum', async () => {
    const query = new ScriptedQuery({ steps: [] });
    const harness = new TaskHarness({
      query,
      claudeVersion: new ExecClaudeVersion({
        minimum: '2.1.326',
        timeoutMs: 1000,
        output: { run: () => Promise.resolve('2.0.9 (Claude Code)\n') },
      }),
    });
    harness.send(starts.text());

    const code = await harness.run();

    expect(code).toBe(1);
    expect(query.calls).toHaveLength(0);
    const result = resultLineSchema.parse(
      JSON.parse(harness.stdoutLines.at(-1) ?? ''),
    );
    expect(result.outcome).toBe('failed');
    expect(result.failureCode).toBe('toolchain_missing');
    expect(result.errors).toEqual([
      'claude 2.0.9 is older than 2.1.326, the oldest version the pinned Agent SDK documents for its default options. Update claude to 2.1.326 or newer.',
    ]);
  });

  it.each([
    ['text that is not JSON', 'not json'],
    ['a start without a question', '{"type":"start"}'],
    ['a cancel line first', cancelText],
  ])('exits 2 with nothing on stdout for %s', async (_name, text) => {
    const { query, harness } = TaskHarness.create([]);
    harness.send(text);

    const code = await harness.run();

    expect(code).toBe(2);
    expect(harness.stdoutLines).toEqual([]);
    expect(harness.stderrText).not.toBe('');
    expect(query.calls).toHaveLength(0);
  });

  it('exits 2 with nothing on stdout when stdin ends without a start line', async () => {
    const { harness } = TaskHarness.create([]);
    harness.stdin.end();

    const code = await harness.run();

    expect(code).toBe(2);
    expect(harness.stdoutLines).toEqual([]);
    expect(harness.stderrText).toBe('No start line on stdin\n');
  });
});
