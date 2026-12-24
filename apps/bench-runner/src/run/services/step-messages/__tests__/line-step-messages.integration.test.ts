import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatLines } from '#src/run/services/chat-session/__tests__/support/chat-lines.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
import { TaskHarness } from '#src/run/services/task-run/__tests__/support/task-harness.ts';

const fixtures = new SdkFixtures();
const chat = new ChatLines();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a message delivered at a step', () => {
  it('reaches the SDK and is acknowledged before the hook returns', async () => {
    const { query, harness } = TaskHarness.create([
      { readAhead: true },
      { awaitRelease: true },
      { yield: fixtures.success({ result: 'one' }) },
      { awaitInputEnd: true },
    ]);
    harness.send(chat.start({ idleTimeoutMs: 1000 }));
    const done = harness.run();
    await harness.untilLines(1);
    const hook = query.calls[0]?.options.hooks?.PostToolUse?.[0]?.hooks[0];

    const step = hook?.(
      {
        hook_event_name: 'PostToolUse',
        session_id: 'session-1',
        transcript_path: '/work/transcript.jsonl',
        cwd: '/work/task-1',
        tool_name: 'Read',
        tool_input: {},
        tool_response: {},
        tool_use_id: 'toolu_1',
      },
      'toolu_1',
      { signal: new AbortController().signal },
    );
    await harness.untilLines(2);
    harness.send(
      '{"type":"message","id":"m-2","text":"Stop that","images":[],"sendNow":true}',
    );
    harness.send('{"type":"messages.done","count":1,"askId":1}');
    await step;

    expect(query.userMessages.at(-1)).toMatchObject({
      priority: 'now',
      origin: { kind: 'human' },
    });
    expect(chat.afterReady(harness.stdoutLines)).toEqual([
      JSON.stringify({ type: 'messages.wanted', mode: 'once', askId: 1 }),
      JSON.stringify({ type: 'message.ack', id: 'm-2' }),
    ]);
    query.release();
    await harness.untilLines(5);
    await vi.advanceTimersByTimeAsync(1000);
    await done;
  });
});

describe('a resumed chat with nothing to read', () => {
  it('asks for the waiting messages before any turn', async () => {
    const { harness } = TaskHarness.create([
      { awaitMessage: true },
      { awaitInputEnd: true },
    ]);
    harness.send(
      chat.start({ resumeSessionId: 'earlier-session', idleTimeoutMs: 1000 }),
    );
    const done = harness.run();
    await harness.untilLines(2);

    expect(chat.afterReady(harness.stdoutLines)).toEqual([chat.wantedIdle()]);
    await vi.advanceTimersByTimeAsync(1000);
    await done;
  });
});
