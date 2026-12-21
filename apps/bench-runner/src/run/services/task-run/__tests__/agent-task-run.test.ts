import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fixedNow,
  StartLines,
} from '#src/protocol/__tests__/support/start-lines.ts';
import { resultLineSchema } from '#src/protocol/contracts/result-line.schema.ts';
import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
import { TaskHarness } from '#src/run/services/task-run/__tests__/support/task-harness.ts';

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

describe('AgentTaskRun failure details', () => {
  it('reports an error flagged success result as runner_error with its text', async () => {
    const { harness } = TaskHarness.create([
      { yield: fixtures.success({ result: 'oops', isError: true }) },
    ]);
    harness.send(starts.text());

    const code = await harness.run();

    expect(code).toBe(1);
    const result = resultLineSchema.parse(
      JSON.parse(harness.stdoutLines.at(-1) ?? ''),
    );
    expect(result.outcome).toBe('failed');
    expect(result.failureCode).toBe('runner_error');
    expect(result.errors).toEqual(['oops']);
  });

  it('names the stop reason when an error result carries no errors', async () => {
    const { harness } = TaskHarness.create([
      { yield: fixtures.failure({ errors: [] }) },
    ]);
    harness.send(starts.text());
    await harness.run();

    const result = resultLineSchema.parse(
      JSON.parse(harness.stdoutLines.at(-1) ?? ''),
    );
    expect(result.errors).toEqual([
      'The agent stopped with error_during_execution',
    ]);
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

describe('AgentTaskRun options', () => {
  it('loads the user, project and local settings', async () => {
    const { query, harness } = TaskHarness.create([
      { yield: fixtures.success({ result: 'The answer.' }) },
    ]);
    harness.send(starts.text());

    await harness.run();

    expect(query.calls).toHaveLength(1);
    expect(query.calls[0]?.options.settingSources).toEqual([
      'user',
      'project',
      'local',
    ]);
  });
});
