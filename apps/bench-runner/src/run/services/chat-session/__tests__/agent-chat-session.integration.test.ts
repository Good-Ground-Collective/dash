import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fixedNow,
  StartLines,
} from '#src/protocol/__tests__/support/start-lines.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
import { ChatLines } from '#src/run/services/task-run/__tests__/support/chat-lines.ts';
import { TaskHarness } from '#src/run/services/task-run/__tests__/support/task-harness.ts';

const fixtures = new SdkFixtures();
const starts = new StartLines();
const chat = new ChatLines();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(new Date(fixedNow));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AgentChatSession acks and defaults', () => {
  it('ignores a message line without an id and writes no ack', async () => {
    const { query, harness } = TaskHarness.create([
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'one' }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start({ idleTimeoutMs: 1000 }));
    const done = harness.run();
    await harness.untilLines(2);

    harness.send('{"type":"message","text":"no id","images":[]}');
    await harness.untilStderr('Ignored stdin line');
    await vi.advanceTimersByTimeAsync(1000);
    await done;

    expect(harness.lineTypes).toEqual(['ready', 'turn.end', 'idle']);
    expect(query.userMessages).toHaveLength(1);
  });

  it('waits 15 minutes for a message when the start line sets no idle timeout', async () => {
    const { harness } = TaskHarness.create([
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'one' }) },
      { awaitInputEnd: true },
    ]);
    harness.send(starts.text({ kind: 'chat' }));
    const done = harness.run();
    await harness.untilLines(2);

    await vi.advanceTimersByTimeAsync(15 * 60_000 - 1);
    expect(harness.lineTypes).toEqual(['ready', 'turn.end']);
    await vi.advanceTimersByTimeAsync(1);

    expect(await done).toBe(0);
    expect(harness.lineTypes).toEqual(['ready', 'turn.end', 'idle']);
  });
});
