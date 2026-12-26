import { describe, expect, it } from 'vitest';

import { InMemoryClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-tokens.ts';
import { StoredClaudeTokenLabels } from '#src/agent-profiles/services/owned-claude-tokens/claude-token-labels.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';

const key = {
  ownerUserId: taskIds.ada,
  id: '00000000-0000-4000-8000-0000000000a9',
};

describe('StoredClaudeTokenLabels', () => {
  it('answers the label alone, and only to the token’s owner', async () => {
    const tokens = new InMemoryClaudeTokens();
    await tokens.create({
      ...key,
      label: 'Personal',
      sealedToken: 'sealed',
      lastFour: 'abcd',
    });
    const labels = new StoredClaudeTokenLabels({ tokens });

    await expect(labels.labelOf(key)).resolves.toBe('Personal');
    await expect(
      labels.labelOf({ ...key, ownerUserId: taskIds.grace }),
    ).resolves.toBeNull();
  });
});
