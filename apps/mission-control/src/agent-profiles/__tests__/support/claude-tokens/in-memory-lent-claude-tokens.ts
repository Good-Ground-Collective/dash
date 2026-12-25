import { z } from 'zod';

import type { InMemoryClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-tokens.ts';
import type {
  LentClaudeToken,
  LentClaudeTokenRepository,
} from '#src/agent-profiles/repositories/lent-claude-tokens/lent-claude-token-repository.ts';

const inMemoryLentClaudeTokensPropsSchema = z.object({
  tokens: z.custom<InMemoryClaudeTokens>(),
});

interface Loan {
  agentProfileId: string;
  claudeTokenId: string;
  pinned: boolean;
}

/** The tokens on loan, read from tokens held in memory. There is no transaction to hold them in. */
export class InMemoryLentClaudeTokens implements LentClaudeTokenRepository {
  private readonly tokens: InMemoryClaudeTokens;
  private readonly loans: Loan[] = [];

  constructor(props: z.input<typeof inMemoryLentClaudeTokensPropsSchema>) {
    this.tokens = inMemoryLentClaudeTokensPropsSchema.parse(props).tokens;
  }

  lend(loan: Loan): void {
    this.loans.push(loan);
  }

  async holdLentTo(props: {
    agentProfileId: string;
    ownerUserId: string;
  }): Promise<LentClaudeToken[]> {
    return this.listLentTo({
      agentProfileIds: [props.agentProfileId],
      ownerUserId: props.ownerUserId,
    });
  }

  async markUsed(props: { claudeTokenId: string; at: Date }): Promise<void> {
    this.tokens.record({
      id: props.claudeTokenId,
      changes: { lastUsedAt: props.at },
    });
  }

  async listLentTo(props: {
    agentProfileIds: readonly string[];
    ownerUserId: string;
  }): Promise<LentClaudeToken[]> {
    const lent: LentClaudeToken[] = [];
    for (const loan of this.loans) {
      const token = await this.tokens.find({ id: loan.claudeTokenId });
      if (
        token?.ownerUserId === props.ownerUserId &&
        props.agentProfileIds.includes(loan.agentProfileId)
      ) {
        lent.push({
          ...token,
          agentProfileId: loan.agentProfileId,
          pinned: loan.pinned,
        });
      }
    }
    return lent;
  }
}
