import { describe, expect, it } from 'vitest';

import { agentQuestionActions } from '#src/messages/agent/agent-question-actions.js';

const entry = { label: 'Open', url: 'https://example.com/a' };

/** Builds action lists for the tests: `count` copies of one entry. */
class ActionLists {
  static of(count: number, changes: Partial<typeof entry> = {}) {
    return Array.from({ length: count }, () => ({ ...entry, ...changes }));
  }
}

describe('agentQuestionActions', () => {
  it.each([
    { count: 0, success: false },
    { count: 1, success: true },
    { count: 4, success: true },
    { count: 5, success: false },
  ])('accepts $count actions: $success', ({ count, success }) => {
    expect(agentQuestionActions.safeParse(ActionLists.of(count)).success).toBe(
      success,
    );
  });

  it.each([
    { length: 60, success: true },
    { length: 61, success: false },
    { length: 0, success: false },
  ])('accepts a $length-character label: $success', ({ length, success }) => {
    const actions = ActionLists.of(1, { label: 'l'.repeat(length) });

    expect(agentQuestionActions.safeParse(actions).success).toBe(success);
  });

  it.each([
    { url: 'https://example.com/a', success: true },
    { url: 'http://example.com', success: false },
    { url: 'javascript:alert(1)', success: false },
    { url: 'https://', success: false },
    { url: 'https://example.com/a b', success: false },
  ])('accepts the URL $url: $success', ({ url, success }) => {
    expect(
      agentQuestionActions.safeParse(ActionLists.of(1, { url })).success,
    ).toBe(success);
  });
});
