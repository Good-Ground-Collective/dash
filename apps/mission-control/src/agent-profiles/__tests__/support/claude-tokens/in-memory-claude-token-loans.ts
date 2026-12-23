import { z } from 'zod';

import {
  AgentProfileNotFoundError,
  ClaudeTokenNotFoundError,
} from '#src/agent-profiles/errors.ts';
import type { AgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import type {
  ClaudeTokenLoanRepository,
  LentProfile,
} from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loan-repository.ts';
import type { LoanReplacement } from '#src/agent-profiles/repositories/claude-token-loans/loan-replacement.ts';
import type { ClaudeTokenRepository } from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';

const inMemoryClaudeTokenLoansPropsSchema = z.object({
  profiles: z.custom<AgentProfileRepository>(),
  tokens: z.custom<ClaudeTokenRepository>(),
});

/** Loans held in memory. A removed token's loans are never listed, as the database's cascade removes them. */
export class InMemoryClaudeTokenLoans implements ClaudeTokenLoanRepository {
  private readonly profiles: AgentProfileRepository;
  private readonly tokens: ClaudeTokenRepository;
  private readonly rows = new Map<string, LoanReplacement['loans']>();

  constructor(props: z.input<typeof inMemoryClaudeTokenLoansPropsSchema>) {
    const parsed = inMemoryClaudeTokenLoansPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.tokens = parsed.tokens;
  }

  async replace(replacement: LoanReplacement): Promise<string[]> {
    const { ownerUserId, agentProfileId, loans } = replacement;
    const profile = await this.profiles.get({
      ownerUserId,
      id: agentProfileId,
    });
    if (profile === null) {
      throw new AgentProfileNotFoundError({ agentProfileId });
    }
    for (const { claudeTokenId } of loans) {
      const token = await this.tokens.get({ ownerUserId, id: claudeTokenId });
      if (token === null) {
        throw new ClaudeTokenNotFoundError({ claudeTokenId });
      }
    }

    const before = this.rows.get(agentProfileId) ?? [];
    this.rows.set(agentProfileId, structuredClone(loans));
    return [
      ...new Set(
        [...before, ...loans].map(({ claudeTokenId }) => claudeTokenId),
      ),
    ];
  }

  async listFor(props: {
    claudeTokenIds: readonly string[];
  }): Promise<Map<string, LentProfile[]>> {
    const listed = new Map<string, LentProfile[]>();
    for (const [agentProfileId, loans] of [...this.rows].toSorted()) {
      for (const { claudeTokenId, pinned } of loans) {
        if (
          props.claudeTokenIds.includes(claudeTokenId) &&
          (await this.tokens.find({ id: claudeTokenId })) !== null
        ) {
          listed.set(claudeTokenId, [
            ...(listed.get(claudeTokenId) ?? []),
            { agentProfileId, pinned },
          ]);
        }
      }
    }
    return listed;
  }
}
