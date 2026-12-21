import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  fixedNow,
  StartLines,
} from '#src/protocol/__tests__/support/start-lines.ts';
import { resultLineSchema } from '#src/protocol/contracts/result-line.schema.ts';
import { ExecClaudeVersionCheck } from '#src/run/services/claude-version-check/exec-claude-version-check.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
import { ScriptedQuery } from '#src/run/services/task-run/__tests__/support/scripted-query.ts';
import { TaskHarness } from '#src/run/services/task-run/__tests__/support/task-harness.ts';

const lineTypeSchema = z.object({ type: z.string() });
const fixtures = new SdkFixtures();
const starts = new StartLines();
const cancelText = '{"type":"cancel","reason":"owner"}';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(new Date(fixedNow));
});

afterEach(() => {
  vi.useRealTimers();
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

describe('AgentTaskRun after an abort', () => {
  it('writes no SDK line after an abort has fired', async () => {
    const { harness } = TaskHarness.create([
      { yieldAfterAbort: fixtures.init({}) },
    ]);
    harness.send(starts.text());
    const done = harness.run();
    await harness.untilLines(1);

    harness.send(cancelText);

    expect(await done).toBe(3);
    await vi.advanceTimersByTimeAsync(0);
    await harness.untilLines(99);
    const types = harness.stdoutLines.map(
      (line) => lineTypeSchema.parse(JSON.parse(line)).type,
    );
    expect(types).toEqual(['ready', 'result']);
    expect(JSON.parse(harness.stdoutLines.at(-1) ?? '')).toMatchObject({
      outcome: 'cancelled',
    });
  });

  it('does not time out early when the allowed time exceeds the timer limit', async () => {
    const { harness } = TaskHarness.create([{ hang: true }]);
    harness.send(
      starts.text({
        timeLimitMs: 3_000_000_000,
        deadline: '2099-01-01T00:00:00.000Z',
      }),
    );
    const done = harness.run();
    await harness.untilLines(1);

    await vi.advanceTimersByTimeAsync(1000);

    expect(harness.stdoutLines).toHaveLength(1);
    harness.send(cancelText);
    expect(await done).toBe(3);
  });
});

describe('AgentTaskRun input', () => {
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

describe('AgentTaskRun toolchain', () => {
  it('fails before the query starts when claude is older than the SDK minimum', async () => {
    const query = new ScriptedQuery({ steps: [] });
    const harness = new TaskHarness({
      query,
      versionCheck: new ExecClaudeVersionCheck({
        minimum: '2.1.326',
        timeoutMs: 1000,
        commandRunner: { run: () => Promise.resolve('2.0.9 (Claude Code)\n') },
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

  it('fails with runner_error when claude prints no version', async () => {
    const query = new ScriptedQuery({ steps: [] });
    const harness = new TaskHarness({
      query,
      versionCheck: new ExecClaudeVersionCheck({
        minimum: '2.1.326',
        timeoutMs: 1000,
        commandRunner: { run: () => Promise.resolve('hello') },
      }),
    });
    harness.send(starts.text());

    const code = await harness.run();

    expect(code).toBe(1);
    const result = resultLineSchema.parse(
      JSON.parse(harness.stdoutLines.at(-1) ?? ''),
    );
    expect(result.failureCode).toBe('runner_error');
    expect(result.errors[0]).toMatch(/^Could not read the version/);
  });
});
