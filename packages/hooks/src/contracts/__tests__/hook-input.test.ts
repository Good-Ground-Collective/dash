import { describe, expect, it } from 'vitest';

import { ClaudeCodeFixtures } from '#src/__tests__/support/claude-code-fixtures/claude-code-fixtures.js';
import { hookInputSchema } from '#src/contracts/hook-input.js';

describe('hookInputSchema for an AskUserQuestion answered in the terminal', () => {
  it('reads the label the owner picked from the captured PostToolUse', () => {
    const input = hookInputSchema.parse(
      ClaudeCodeFixtures.payload(ClaudeCodeFixtures.TERMINAL_OPTION_POST),
    );

    expect(input.toolAnswers).toEqual({
      'Are you planning to build something new in this project today?': 'Yes',
    });
    expect(input.toolUseId).toBe('toolu_fixture_option');
  });

  it('reads the free text the owner typed from the captured PostToolUse', () => {
    const input = hookInputSchema.parse(
      ClaudeCodeFixtures.payload(ClaudeCodeFixtures.TERMINAL_FREE_TEXT_POST),
    );

    expect(input.toolAnswers).toEqual({
      'What kind of thing do you want to build?': 'A vr app',
    });
  });

  it('has no answers on the PreToolUse, which is sent before anyone answers', () => {
    const input = hookInputSchema.parse(
      ClaudeCodeFixtures.payload(ClaudeCodeFixtures.TERMINAL_OPTION_PRE),
    );

    expect(input.toolAnswers).toBeUndefined();
  });

  it('drops answers that are not text instead of failing the hook', () => {
    const input = hookInputSchema.parse({
      ...ClaudeCodeFixtures.payload(ClaudeCodeFixtures.TERMINAL_OPTION_POST),
      tool_response: { answers: { question: ['Yes'] } },
    });

    expect(input.toolAnswers).toBeUndefined();
  });
});
