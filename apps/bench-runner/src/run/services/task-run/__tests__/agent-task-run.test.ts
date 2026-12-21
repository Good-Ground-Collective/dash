import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fixedNow,
  StartLines,
} from '#src/protocol/__tests__/support/start-lines.ts';
import { resultLineSchema } from '#src/protocol/contracts/result-line.schema.ts';
import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';
import { ControlledAnswerPublisher } from '#src/run/services/task-run/__tests__/support/controlled-answer-publisher.ts';
import { ScriptedQuery } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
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
        type: 'artifact',
        artifactId: 'artifact-1',
        version: 1,
        verdict: 'accepted',
      }),
      JSON.stringify({
        type: 'result',
        sessionId: 'session-1',
        durationMs: 1234,
        costUsd: 0.25,
        numTurns: 3,
        outcome: 'done',
        answer: 'The answer.',
        artifactId: 'artifact-1',
        version: 1,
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

  it('hands every tool call that reaches canUseTool to the task permissions', async () => {
    const { query, harness } = TaskHarness.create([
      { call: { toolName: 'Bash', input: { command: 'ls' } } },
      { yield: fixtures.success({ result: 'ok' }) },
    ]);
    harness.send(starts.text());

    await harness.run();

    expect(query.decisions).toEqual([
      { behavior: 'deny', message: 'Denied for the test' },
    ]);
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

class Publishing {
  static harness(publisher: ControlledAnswerPublisher): TaskHarness {
    return new TaskHarness({
      query: new ScriptedQuery({
        steps: [{ yield: fixtures.success({ result: 'The answer.' }) }],
      }),
      answerPublisher: publisher,
    });
  }
}

describe('AgentTaskRun stopped while the answer is publishing', () => {
  it('waits for the publish when the owner cancels, then prints the artifact before the result', async () => {
    const publisher = new ControlledAnswerPublisher();
    const harness = Publishing.harness(publisher);
    harness.send(starts.text());
    const done = harness.run();
    await publisher.started;

    harness.send(cancelText);
    await harness.untilStderr('Cancel requested');
    await Promise.resolve();
    expect(harness.lineTypes).toEqual(['ready']);
    publisher.settle('accepted');

    expect(await done).toBe(0);
    expect(harness.lineTypes).toEqual(['ready', 'artifact', 'result']);
    expect(harness.result).toMatchObject({
      outcome: 'done',
      artifactId: 'artifact-1',
      version: 1,
    });
  });

  it('waits for the publish when the time limit fires, then prints the artifact before the result', async () => {
    const publisher = new ControlledAnswerPublisher();
    const harness = Publishing.harness(publisher);
    harness.send(starts.text({ timeLimitMs: 5000 }));
    const done = harness.run();
    await publisher.started;

    await vi.advanceTimersByTimeAsync(5000);
    expect(harness.lineTypes).toEqual(['ready']);
    publisher.settle('accepted');

    expect(await done).toBe(0);
    expect(harness.lineTypes).toEqual(['ready', 'artifact', 'result']);
    expect(harness.result).toMatchObject({
      outcome: 'done',
      artifactId: 'artifact-1',
    });
  });
});

describe('AgentTaskRun stopped in the tick the answer publishes', () => {
  it('reports the finished answer when the publish settles in the tick the owner cancels', async () => {
    const publisher = new ControlledAnswerPublisher();
    publisher.settleWhenAborted('accepted');
    const harness = Publishing.harness(publisher);
    harness.send(starts.text());
    const done = harness.run();
    await publisher.started;

    harness.send(cancelText);

    expect(await done).toBe(0);
    expect(harness.lineTypes).toEqual(['ready', 'artifact', 'result']);
    expect(harness.result).toMatchObject({
      outcome: 'done',
      artifactId: 'artifact-1',
    });
  });

  it('reports the finished answer when the publish settles in the tick the time limit fires', async () => {
    const publisher = new ControlledAnswerPublisher();
    publisher.settleWhenAborted('queued');
    const harness = Publishing.harness(publisher);
    harness.send(starts.text({ timeLimitMs: 5000 }));
    const done = harness.run();
    await publisher.started;

    await vi.advanceTimersByTimeAsync(5000);

    expect(await done).toBe(0);
    expect(harness.lineTypes).toEqual(['ready', 'artifact', 'result']);
    expect(harness.result).toMatchObject({
      outcome: 'done',
      artifactId: 'artifact-1',
    });
  });
});
