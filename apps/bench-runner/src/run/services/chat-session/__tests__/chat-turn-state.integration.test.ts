import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fixedNow } from '#src/protocol/__tests__/support/start-lines.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
import { ChatLines } from '#src/run/services/chat-session/__tests__/support/chat-lines.ts';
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

describe('ChatTurnState after a merged turn', () => {
  it('reports a later failure as failed after an idle interrupt', async () => {
    const { query, harness } = TaskHarness.create([
      { awaitMessage: true },
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'both' }) },
      { awaitMessage: true },
      { yield: fixtures.failure({ errors: ['boom'] }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start({ idleTimeoutMs: 1000 }));
    const done = harness.run();
    await harness.untilLines(1);
    harness.sendMessage('second', [], 'm-2');
    await harness.untilLines(4);
    harness.sendInterrupt();
    await query.untilInterrupts(1);
    harness.sendMessage('third', [], 'm-3');
    await harness.untilLines(7);
    await vi.advanceTimersByTimeAsync(1000);

    expect(await done).toBe(0);
    expect(query.interrupts).toBe(1);
    expect(harness.stderrText).not.toContain('Ignored interrupt');
    expect(harness.stdoutLines).toContain(chat.turnEnd('failed', ['boom']));
  });
});

describe('AgentChatSession init on resume', () => {
  it('does not count an init before any prompt read as turn activity', async () => {
    const { harness } = TaskHarness.create([
      { yield: fixtures.init({}) },
      { awaitMessage: true },
      { awaitInputEnd: true },
    ]);
    harness.send(
      chat.start({ resumeSessionId: 'earlier-session', idleTimeoutMs: 1000 }),
    );
    const done = harness.run();
    await harness.untilLines(1);

    await vi.advanceTimersByTimeAsync(1000);

    expect(await done).toBe(0);
    expect(harness.stdoutLines.at(-1)).toBe(chat.idle('session-1', 'none'));
  });
});
