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

describe('ChatSpend on the idle line', () => {
  it('carries the last result cost and the summed turns after two turns', async () => {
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
    expect(harness.stdoutLines.at(-1)).toBe(
      chat.idle('session-1', 'completed-then-failed'),
    );
  });
});
