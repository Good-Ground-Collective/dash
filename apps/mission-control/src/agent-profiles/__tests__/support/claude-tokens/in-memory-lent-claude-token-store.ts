import { randomUUID } from 'node:crypto';

import { InMemoryClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-tokens.ts';
import { InMemoryLentClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-lent-claude-tokens.ts';
import type { LentClaudeTokenStore } from '#src/agent-profiles/__tests__/support/claude-tokens/lent-claude-token-world.ts';

export class InMemoryLentClaudeTokenStore implements LentClaudeTokenStore {
  readonly tokens = new InMemoryClaudeTokens();
  readonly lent = new InMemoryLentClaudeTokens({ tokens: this.tokens });

  async addAgent(): Promise<string> {
    return randomUUID();
  }

  async addLoan(loan: {
    agentProfileId: string;
    claudeTokenId: string;
    pinned: boolean;
  }): Promise<void> {
    this.lent.lend(loan);
  }
}
