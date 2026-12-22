import { describe, expect, it } from 'vitest';

import { AgentChatMessageTranslator } from '#src/run/services/chat-message-translator/agent-chat-message-translator.ts';
import { SdkFixtures } from '#src/run/services/sdk-message-translator/__tests__/support/sdk-fixtures.ts';

const fixtures = new SdkFixtures();
const translator = new AgentChatMessageTranslator({
  textLimitBytes: 64 * 1024,
  toolInputLimitBytes: 16 * 1024,
  lineLimitBytes: 256 * 1024,
  errorLimitBytes: 100,
  errorLimitCount: 2,
});

describe('AgentChatMessageTranslator', () => {
  it('reads text deltas of the main session only', () => {
    expect(translator.delta(fixtures.textDelta({ text: 'Hi' }))).toBe('Hi');
    expect(
      translator.delta(
        fixtures.textDelta({ text: 'Hi', parentToolUseId: 't' }),
      ),
    ).toBeNull();
    expect(translator.delta(fixtures.success({ result: 'x' }))).toBeNull();
  });

  it('turns main-session text and tool_use blocks into lines in order', () => {
    const lines = translator.blocks(
      fixtures.assistant({
        content: [
          { type: 'text', text: 'Reading' },
          {
            type: 'tool_use',
            id: 'toolu_1',
            name: 'Read',
            input: { path: 'a' },
          },
        ],
      }),
    );

    expect(lines).toEqual([
      { type: 'text', text: 'Reading' },
      {
        type: 'tool',
        toolName: 'Read',
        input: '{"path":"a"}',
        truncated: false,
      },
    ]);
  });

  it('ignores assistant messages of subagents', () => {
    expect(
      translator.blocks(
        fixtures.assistant({
          parentToolUseId: 'toolu_9',
          content: [{ type: 'text', text: 'inner' }],
        }),
      ),
    ).toEqual([]);
  });
});

describe('AgentChatMessageTranslator limits', () => {
  it('cuts a tool input to 16 KiB and marks it', () => {
    const [line] = translator.blocks(
      fixtures.assistant({
        content: [
          {
            type: 'tool_use',
            id: 'toolu_1',
            name: 'Write',
            input: { content: 'é'.repeat(20_000) },
          },
        ],
      }),
    );

    expect(line).toMatchObject({ type: 'tool', truncated: true });
    expect(
      Buffer.byteLength(line && 'input' in line ? line.input : ''),
    ).toBeLessThanOrEqual(16 * 1024);
  });

  it('keeps a line of control characters under 256 KiB once escaped', () => {
    const line = translator.deltaLine('\u0001'.repeat(100_000));

    expect(Buffer.byteLength(JSON.stringify(line))).toBeLessThan(256 * 1024);
  });
});

describe('AgentChatMessageTranslator turn end', () => {
  it('reports completed, interrupted and failed turns', () => {
    expect(
      translator.turnEnd(fixtures.success({ result: 'ok' }), false),
    ).toMatchObject({
      type: 'turn.end',
      outcome: 'completed',
      errors: [],
    });
    expect(
      translator.turnEnd(fixtures.failure({ errors: ['x'] }), true),
    ).toMatchObject({
      outcome: 'interrupted',
      errors: [],
    });
    expect(
      translator.turnEnd(fixtures.failure({ errors: ['x'] }), false),
    ).toMatchObject({
      outcome: 'failed',
      errors: ['x'],
    });
  });

  it('caps the number and size of turn errors', () => {
    const line = translator.turnEnd(
      fixtures.failure({ errors: ['a'.repeat(500), 'b', 'c'] }),
      false,
    );

    expect(line?.errors).toEqual(['a'.repeat(100), 'b']);
  });
});
