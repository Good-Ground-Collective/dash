import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fixedNow,
  StartLines,
} from '#src/protocol/__tests__/support/start-lines.ts';
import { ChatLines } from '#src/run/services/chat-session/__tests__/support/chat-lines.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';
import { TaskHarness } from '#src/run/services/task-run/__tests__/support/task-harness.ts';

const fixtures = new SdkFixtures();
const starts = new StartLines();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(new Date(fixedNow));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AgentSdkMessageTranslator rate limit in a run', () => {
  it('writes a line for each rate limit event with a readable status', async () => {
    const { harness } = TaskHarness.create([
      { yield: fixtures.rateLimit({ status: 'allowed', utilization: 0.1 }) },
      { yield: fixtures.rateLimit({ status: 'unheard_of' }) },
      { yield: fixtures.rateLimit({ status: 'x'.repeat(64) }) },
      { yield: fixtures.rateLimit({ status: 'x'.repeat(65) }) },
      { yield: fixtures.rateLimit({ status: '' }) },
      { yield: fixtures.success({ result: 'ok' }) },
    ]);
    harness.send(starts.text());

    await harness.run();

    expect(harness.lineTypes).toEqual([
      'ready',
      'rate_limit',
      'rate_limit',
      'rate_limit',
      'artifact',
      'result',
    ]);
    expect(harness.stdoutLines[1]).toBe(
      JSON.stringify({
        type: 'rate_limit',
        status: 'allowed',
        utilization: 0.1,
        observedAt: fixedNow,
      }),
    );
    expect(harness.stdoutLines.slice(2, 4)).toEqual(
      ['unheard_of', 'x'.repeat(64)].map((status) =>
        JSON.stringify({
          type: 'rate_limit',
          status,
          observedAt: fixedNow,
        }),
      ),
    );
  });
});

describe('AgentSdkMessageTranslator refused token in a run', () => {
  it('ends with claude_auth_failed and publishes no answer', async () => {
    const { harness } = TaskHarness.create([
      { yield: fixtures.init({ sessionId: 's-9' }) },
      {
        yield: fixtures.assistant({
          content: [{ type: 'text', text: 'Invalid API key' }],
          error: 'authentication_failed',
        }),
      },
      { yield: fixtures.success({ result: 'ok' }) },
    ]);
    harness.send(starts.text());

    const code = await harness.run();

    expect(code).not.toBe(0);
    expect(harness.lineTypes).toEqual(['ready', 'session', 'result']);
    expect(harness.result).toMatchObject({
      outcome: 'failed',
      failureCode: 'claude_auth_failed',
      sessionId: 's-9',
    });
  });

  it('ends a chat session the same way', async () => {
    const { harness } = TaskHarness.create([
      { awaitMessage: true },
      {
        yield: fixtures.assistant({
          content: [{ type: 'text', text: 'Invalid API key' }],
          error: 'authentication_failed',
        }),
      },
      { awaitInputEnd: true },
    ]);
    harness.send(new ChatLines().start());

    await harness.run();

    expect(harness.lineTypes).toEqual(['ready', 'result']);
    expect(harness.result.failureCode).toBe('claude_auth_failed');
  });
});
