import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fixedNow,
  StartLines,
} from '#src/protocol/__tests__/support/start-lines.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
import { ChatLines } from '#src/run/services/chat-session/__tests__/support/chat-lines.ts';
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

describe('AgentChatSession merged turns and failures', () => {
  it('goes idle when two queued messages are answered by one result', async () => {
    const { harness } = TaskHarness.create([
      { awaitMessage: true },
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'both' }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start({ idleTimeoutMs: 1000 }));
    const done = harness.run();
    await harness.untilLines(1);
    harness.sendMessage('second', [], 'm-2');
    await harness.untilLines(3);

    await vi.advanceTimersByTimeAsync(1000);

    expect(await done).toBe(0);
    expect(harness.lineTypes).toEqual([
      'ready',
      'message.ack',
      'turn.end',
      'idle',
    ]);
  });
});

describe('AgentChatSession failures', () => {
  it('keeps reading stdin when interrupt rejects, and reports it', async () => {
    const { harness } = TaskHarness.create(
      [
        { awaitMessage: true },
        { awaitInterrupt: true },
        { yield: fixtures.success({ result: 'one' }) },
        { awaitMessage: true },
        { yield: fixtures.success({ result: 'two' }) },
        { awaitInputEnd: true },
      ],
      'interrupt boom',
    );
    harness.send(chat.start({ idleTimeoutMs: 1000 }));
    const done = harness.run();
    await harness.untilLines(1);

    harness.sendInterrupt();
    await harness.untilStderr('interrupt boom');
    await harness.untilLines(2);
    harness.sendMessage('later', [], 'm-9');
    await harness.untilLines(4);
    await vi.advanceTimersByTimeAsync(1000);

    expect(await done).toBe(0);
    expect(harness.stderrText).toContain(
      'Interrupt failed: Error: interrupt boom',
    );
    expect(harness.stdoutLines).toContain(
      JSON.stringify({ type: 'message.ack', id: 'm-9' }),
    );
    expect(harness.stdoutLines).toContain(chat.turnEnd('completed'));
  });

  it('writes no ack for a message that arrives after the input closed', async () => {
    const { query, harness } = TaskHarness.create([
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'one' }) },
      { awaitInputEnd: true },
      { awaitRelease: true },
    ]);
    harness.send(chat.start({ idleTimeoutMs: 1000 }));
    const done = harness.run();
    await harness.untilLines(2);
    await vi.advanceTimersByTimeAsync(1000);

    harness.sendMessage('too late', [], 'm-late');
    await harness.untilStderr('m-late not queued');
    query.release();

    expect(await done).toBe(0);
    expect(harness.stderrText).toContain('Message m-late not queued');
    expect(harness.lineTypes).toEqual(['ready', 'turn.end', 'idle']);
  });
});

describe('AgentChatSession interrupt after read-ahead', () => {
  it('honours an interrupt during a follow-up read before the first result', async () => {
    const { query, harness } = TaskHarness.create([
      { awaitMessage: true },
      { readAhead: true },
      { awaitRelease: true },
      { yield: fixtures.success({ result: 'one' }) },
      { yield: fixtures.textDelta({ text: 'Working' }) },
      { awaitInterrupt: true },
      { yield: fixtures.failure({ errors: ['aborted'] }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start({ idleTimeoutMs: 1000 }));
    const done = harness.run();
    await harness.untilLines(1);
    harness.sendMessage('second', [], 'm-2');
    await harness.untilLines(2);
    query.release();
    await harness.untilLines(3);
    await vi.advanceTimersByTimeAsync(150);
    await harness.untilLines(4);

    harness.sendInterrupt();
    await harness.untilLines(5);
    await vi.advanceTimersByTimeAsync(1000);

    expect(await done).toBe(0);
    expect(query.interrupts).toBe(1);
    expect(chat.afterReady(harness.stdoutLines)).toEqual([
      JSON.stringify({ type: 'message.ack', id: 'm-2' }),
      chat.turnEnd('completed'),
      JSON.stringify({ type: 'text.delta', text: 'Working' }),
      chat.turnEnd('interrupted'),
      chat.idle('session-1', 'completed-then-failed'),
    ]);
  });
});

describe('AgentChatSession interrupt after a read-ahead turn ends', () => {
  it('honours an interrupt sent after the turn ended but before the follow-up yields', async () => {
    const { query, harness } = TaskHarness.create([
      { awaitMessage: true },
      { readAhead: true },
      { awaitRelease: true },
      { yield: fixtures.success({ result: 'one' }) },
      { awaitInterrupt: true },
      { yield: fixtures.failure({ errors: ['aborted'] }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start({ idleTimeoutMs: 1000 }));
    const done = harness.run();
    await harness.untilLines(1);
    harness.sendMessage('second', [], 'm-2');
    await harness.untilLines(2);
    query.release();
    await harness.untilLines(3);

    harness.sendInterrupt();
    await harness.untilLines(4);
    await vi.advanceTimersByTimeAsync(1000);

    expect(await done).toBe(0);
    expect(query.interrupts).toBe(1);
    expect(harness.stderrText).not.toContain('Ignored interrupt');
  });
});

describe('AgentChatSession idle after read-ahead', () => {
  it('does not go idle while a follow-up read ahead is still being answered', async () => {
    const { query, harness } = TaskHarness.create([
      { awaitMessage: true },
      { readAhead: true },
      { awaitRelease: true },
      { yield: fixtures.success({ result: 'one' }) },
      { yield: fixtures.textDelta({ text: 'Working' }) },
      { awaitRelease: true },
      { yield: fixtures.success({ result: 'two' }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start({ idleTimeoutMs: 1000 }));
    const done = harness.run();
    await harness.untilLines(1);
    harness.sendMessage('second', [], 'm-2');
    await harness.untilLines(2);
    query.release();
    await harness.untilLines(3);
    await vi.advanceTimersByTimeAsync(150);
    await harness.untilLines(4);

    await vi.advanceTimersByTimeAsync(5000);
    expect(harness.lineTypes).not.toContain('idle');
    harness.sendMessage('third', [], 'm-3');
    await harness.untilLines(5);
    expect(harness.stdoutLines).toContain(
      JSON.stringify({ type: 'message.ack', id: 'm-3' }),
    );

    query.release();
    await harness.untilLines(6);
    await vi.advanceTimersByTimeAsync(1000);

    expect(await done).toBe(0);
    expect(harness.stdoutLines.at(-1)).toBe(
      chat.idle('session-1', 'completed-twice'),
    );
  });
});

describe('AgentChatSession empty messages', () => {
  it('ignores a message with no text and no images and writes no ack', async () => {
    const { query, harness } = TaskHarness.create([
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'one' }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start({ idleTimeoutMs: 1000 }));
    const done = harness.run();
    await harness.untilLines(2);

    harness.sendMessage('', [], 'm-empty');
    await harness.untilStderr('Ignored stdin line');
    await vi.advanceTimersByTimeAsync(1000);
    await done;

    expect(harness.lineTypes).toEqual(['ready', 'turn.end', 'idle']);
    expect(query.userMessages).toHaveLength(1);
  });
});

describe('AgentChatSession stdin lines', () => {
  it('logs and ignores unknown line types in chat', async () => {
    const { harness } = TaskHarness.create([
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'one' }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start({ idleTimeoutMs: 1000 }));
    const done = harness.run();
    await harness.untilLines(2);

    harness.send('{"type":"mystery"}');
    await harness.untilStderr('Ignored stdin line');
    await vi.advanceTimersByTimeAsync(1000);
    await done;

    expect(harness.stderrText).toContain('Ignored stdin line');
  });

  it('ignores message lines in a research task', async () => {
    const { query, harness } = TaskHarness.create([
      { yieldAfterAbort: fixtures.success({ result: 'x' }) },
    ]);
    harness.send(starts.text());
    const done = harness.run();
    await harness.untilLines(1);

    harness.sendMessage('hello');
    await harness.untilStderr('needs a chat session');
    harness.send('{"type":"cancel","reason":"owner"}');
    await done;

    expect(harness.stderrText).toContain('message needs a chat session');
    expect(query.calls[0]?.prompt).toEqual(expect.any(String));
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
