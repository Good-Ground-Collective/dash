import { describe, expect, it } from 'vitest';

import { NeedsYouItemAsks } from '#src/agents/repositories/needs-you-item-asks/needs-you-item-asks.ts';
import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';

class StoredQuestions {
  static of(actions?: { label: string; url: string }[]) {
    const message = AgentQuestionFixtures.message();
    if (actions !== undefined) message.payload.actions = actions;
    return {
      id: '30000000-0000-4000-8000-000000000001',
      message,
      openedAt: new Date('2026-12-01T10:00:00Z'),
    };
  }
}

describe('NeedsYouItemAsks.of carrying actions', () => {
  it('returns the actions of the question', () => {
    const actions = [{ label: 'Open', url: 'https://example.com/a' }];

    expect(NeedsYouItemAsks.of(StoredQuestions.of(actions)).actions).toEqual(
      actions,
    );
  });

  it('leaves actions out when the question has none', () => {
    expect(NeedsYouItemAsks.of(StoredQuestions.of())).not.toHaveProperty(
      'actions',
    );
  });
});
