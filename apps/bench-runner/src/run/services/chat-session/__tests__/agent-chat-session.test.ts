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

describe('AgentChatSession turns', () => {
  it('keeps the session open and runs the next message as the next turn', async () => {
    const { query, harness } = TaskHarness.create([
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'one' }) },
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'two' }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start());
    const done = harness.run();
    await harness.untilLines(2);

    harness.sendMessage('And then?', [], 'm-7');
    await harness.untilLines(4);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(await done).toBe(0);
    expect(query.userMessages.map((message) => message.message.content)).toEqual([
      [{ type: 'text', text: 'How does the lease work?' }],
      [{ type: 'text', text: 'And then?' }],
    ]);
    expect(harness.lineTypes).toEqual([
      'ready',
      'turn.end',
      'message.ack',
      'turn.end',
      'idle',
    ]);
    expect(harness.stdoutLines[2]).toBe(
      JSON.stringify({ type: 'message.ack', id: 'm-7' }),
    );
  });

  it('streams text as one coalesced delta per interval and one text line per block', async () => {
    const { harness } = TaskHarness.create([
      { awaitMessage: true },
      { yield: fixtures.init({}) },
      { yield: fixtures.textDelta({ text: 'He' }) },
      { yield: fixtures.textDelta({ text: 'llo' }) },
      { yieldAfterAbort: fixtures.textDelta({ text: 'unused' }) },
    ]);
    harness.send(chat.start());
    const done = harness.run();
    await harness.untilLines(2);
    await vi.advanceTimersByTimeAsync(150);
    await harness.untilLines(3);

    expect(chat.afterReady(harness.stdoutLines).slice(1)).toEqual([
      JSON.stringify({ type: 'text.delta', text: 'Hello' }),
    ]);

    harness.send('{"type":"cancel","reason":"owner"}');
    await done;
  });

});

describe('AgentChatSession output', () => {
  it('writes finished text and tool calls, and drops deltas the text supersedes', async () => {
    const { harness } = TaskHarness.create([
      { awaitMessage: true },
      { yield: fixtures.textDelta({ text: 'Sure' }) },
      {
        yield: fixtures.assistant({
          content: [
            { type: 'text', text: 'Sure.' },
            { type: 'tool_use', id: 'toolu_1', name: 'Read', input: { path: 'a.ts' } },
          ],
        }),
      },
      {
        yield: fixtures.assistant({
          parentToolUseId: 'toolu_9',
          content: [{ type: 'text', text: 'subagent' }],
        }),
      },
      { yield: fixtures.success({ result: 'Sure.' }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start());
    const done = harness.run();
    await harness.untilLines(5);
    await vi.advanceTimersByTimeAsync(60_000);
    await done;

    expect(chat.afterReady(harness.stdoutLines)).toEqual([
      JSON.stringify({ type: 'text', text: 'Sure.' }),
      JSON.stringify({
        type: 'tool',
        toolName: 'Read',
        input: '{"path":"a.ts"}',
        truncated: false,
      }),
      chat.turnEnd('completed'),
      JSON.stringify({ type: 'idle', sessionId: 'session-1' }),
    ]);
  });

});

describe('AgentChatSession input', () => {
  it('passes partial messages on and the owner images as base64 blocks', async () => {
    const { query, harness } = TaskHarness.create([
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'one' }) },
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'two' }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start());
    const done = harness.run();
    await harness.untilLines(2);
    harness.sendMessage('Here', [{ mediaType: 'image/png', data: 'QUJD' }]);
    await harness.untilLines(3);
    await vi.advanceTimersByTimeAsync(60_000);
    await done;

    expect(query.calls[0]?.options).toMatchObject({ includePartialMessages: true });
    expect(query.calls[0]?.options).not.toHaveProperty('resume');
    expect(query.userMessages[1]).toMatchObject({
      origin: { kind: 'human' },
      message: {
        content: [
          { type: 'text', text: 'Here' },
          {
            type: 'image',
            source: { type: 'base64', media_type: 'image/png', data: 'QUJD' },
          },
        ],
      },
    });
  });
});

describe('AgentChatSession interrupt', () => {
  it('calls interrupt, reports the turn as interrupted and stays open', async () => {
    const { query, harness } = TaskHarness.create([
      { awaitMessage: true },
      { awaitInterrupt: true },
      { yield: fixtures.failure({ errors: ['aborted'] }) },
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'next' }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start());
    const done = harness.run();
    await harness.untilLines(1);

    harness.sendInterrupt();
    await harness.untilLines(2);
    harness.sendMessage('Try again');
    await harness.untilLines(4);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(await done).toBe(0);
    expect(query.interrupts).toBe(1);
    expect(chat.afterReady(harness.stdoutLines)).toEqual([
      chat.turnEnd('interrupted'),
      JSON.stringify({ type: 'message.ack', id: 'message-1' }),
      chat.turnEnd('completed'),
      JSON.stringify({ type: 'idle', sessionId: 'session-1' }),
    ]);
  });

  it('ignores an interrupt while no turn runs', async () => {
    const { query, harness } = TaskHarness.create([
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'one' }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start());
    const done = harness.run();
    await harness.untilLines(2);

    harness.sendInterrupt();
    await harness.untilStderr('no turn is running');
    await vi.advanceTimersByTimeAsync(60_000);
    await done;

    expect(query.interrupts).toBe(0);
    expect(harness.stderrText).toContain('Ignored interrupt: no turn is running');
  });
});

describe('AgentChatSession idle exit and resume', () => {
  it('closes the input, writes idle with the session id and exits 0', async () => {
    const { harness } = TaskHarness.create([
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'one' }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start({ idleTimeoutMs: 5000 }));
    const done = harness.run();
    await harness.untilLines(2);

    await vi.advanceTimersByTimeAsync(4999);
    expect(harness.lineTypes).not.toContain('idle');
    await vi.advanceTimersByTimeAsync(1);

    expect(await done).toBe(0);
    expect(harness.stdoutLines.at(-1)).toBe(
      JSON.stringify({ type: 'idle', sessionId: 'session-1' }),
    );
  });

  it('treats the throw after an interrupted turn and an idle close as a clean idle exit', async () => {
    const { harness } = TaskHarness.create([
      { awaitMessage: true },
      { awaitInterrupt: true },
      { yield: fixtures.failure({ errors: ['aborted'] }) },
      { awaitInputEnd: true },
      { throw: 'Claude Code returned an error result' },
    ]);
    harness.send(chat.start({ idleTimeoutMs: 5000 }));
    const done = harness.run();
    await harness.untilLines(1);
    harness.sendInterrupt();
    await harness.untilLines(2);

    await vi.advanceTimersByTimeAsync(5000);

    expect(await done).toBe(0);
    expect(harness.stdoutLines.at(-1)).toBe(
      JSON.stringify({ type: 'idle', sessionId: 'session-1' }),
    );
  });

});

describe('AgentChatSession resume', () => {
  it('resumes the given session and waits for the first owner message', async () => {
    const { query, harness } = TaskHarness.create([
      { awaitMessage: true },
      { yield: fixtures.success({ result: 'continued' }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start({ resumeSessionId: 'earlier-session' }));
    const done = harness.run();
    await harness.untilLines(1);

    harness.sendMessage('Carry on');
    await harness.untilLines(2);
    await vi.advanceTimersByTimeAsync(60_000);
    await done;

    expect(query.calls[0]?.options).toMatchObject({ resume: 'earlier-session' });
    expect(query.calls[0]?.options).not.toHaveProperty('sessionId');
    expect(query.userMessages.map((message) => message.message.content)).toEqual([
      [{ type: 'text', text: 'Carry on' }],
    ]);
  });

  it('exits idle with the resumed session id when no message ever comes', async () => {
    const { harness } = TaskHarness.create([
      { awaitMessage: true },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start({ resumeSessionId: 'earlier-session', idleTimeoutMs: 1000 }));
    const done = harness.run();
    await harness.untilLines(1);

    await vi.advanceTimersByTimeAsync(1000);

    expect(await done).toBe(0);
    expect(harness.stdoutLines.at(-1)).toBe(
      JSON.stringify({ type: 'idle', sessionId: 'earlier-session' }),
    );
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
