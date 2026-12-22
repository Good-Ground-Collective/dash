import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fixedNow } from '#src/protocol/__tests__/support/start-lines.ts';
import { ChatLines } from '#src/run/services/chat-session/__tests__/support/chat-lines.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
import { TaskHarness } from '#src/run/services/task-run/__tests__/support/task-harness.ts';

const fixtures = new SdkFixtures();
const chat = new ChatLines();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(new Date(fixedNow));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AgentTaskRun chat without a time cap', () => {
  it('keeps a chat running past timeLimitMs and the deadline, then ends it idle', async () => {
    const { harness } = TaskHarness.create([
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'one' }) },
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'two' }) },
      { awaitInputEnd: true },
    ]);
    harness.send(
      chat.start({
        timeLimitMs: 5000,
        deadline: '2026-01-01T00:00:10.000Z',
        idleTimeoutMs: 60_000,
      }),
    );
    const done = harness.run();
    await harness.untilLines(2);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(harness.lineTypes).toEqual(['ready', 'turn.end']);
    harness.sendMessage('again', [], 'm-2');
    await harness.untilLines(4);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(await done).toBe(0);
    expect(harness.lineTypes).toEqual([
      'ready',
      'turn.end',
      'message.ack',
      'turn.end',
      'idle',
    ]);
    expect(harness.stdoutLines.at(-1)).toBe(chat.idle());
  });

  it('still cancels a chat on a cancel line', async () => {
    const { harness } = TaskHarness.create([{ hang: true }]);
    harness.send(chat.start({ timeLimitMs: 5000 }));
    const done = harness.run();
    await harness.untilLines(1);

    harness.send('{"type":"cancel","reason":"owner"}');

    expect(await done).toBe(3);
    expect(harness.lineTypes.at(-1)).toBe('result');
  });
});

describe('AgentTaskRun chat idle spend', () => {
  it('carries the last result spend after two turns', async () => {
    const { harness } = TaskHarness.create([
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'one' }) },
      { awaitMessage: true },
      { yield: fixtures.failure({ errors: ['x'] }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start({ idleTimeoutMs: 1000 }));
    const done = harness.run();
    await harness.untilLines(2);
    harness.sendMessage('again', [], 'm-2');
    await harness.untilLines(4);
    await vi.advanceTimersByTimeAsync(1000);

    expect(await done).toBe(0);
    expect(harness.stdoutLines.at(-1)).toBe(chat.idle('session-1', 'failed'));
  });
});
