import { z } from 'zod';

import type { InMemoryAgentProfiles } from '#src/agent-profiles/__tests__/support/in-memory-agent-profiles.ts';
import {
  AgentProfileNotFoundError,
  ClaudeTokenNotFoundError,
} from '#src/agent-profiles/errors.ts';
import type {
  ClaudeTokenLoanRepository,
  LentProfile,
} from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loan-repository.ts';
import type { LoanReplacement } from '#src/agent-profiles/repositories/claude-token-loans/loan-replacement.ts';
import type { ClaudeTokenRepository } from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const inMemoryClaudeTokenLoansPropsSchema = z.object({
  profiles: z.custom<InMemoryAgentProfiles>(),
  tokens: z.custom<ClaudeTokenRepository>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** Loans held in memory. A removed token's loans are never listed, as the database's cascade removes them. */
export class InMemoryClaudeTokenLoans implements ClaudeTokenLoanRepository {
  private readonly profiles: InMemoryAgentProfiles;
  private readonly tokens: ClaudeTokenRepository;
  private readonly workspaces: Pick<WorkspaceRepository, 'membership'>;
  private rows: (LentProfile & {
    claudeTokenId: string;
    lenderUserId: string;
  })[] = [];

  constructor(props: z.input<typeof inMemoryClaudeTokenLoansPropsSchema>) {
    const parsed = inMemoryClaudeTokenLoansPropsSchema.parse(props);
    this.profiles = parsed.profiles;
    this.tokens = parsed.tokens;
    this.workspaces = parsed.workspaces;
  }

  async replace(replacement: LoanReplacement): Promise<string[]> {
    const { workspaceId, lenderUserId, agentProfileId, loans } = replacement;
    if (
      this.profiles.workspaceOf(agentProfileId) !== workspaceId ||
      !(await this.isMember({ userId: lenderUserId, workspaceId }))
    ) {
      throw new AgentProfileNotFoundError({ agentProfileId });
    }
    for (const { claudeTokenId } of loans) {
      const token = await this.tokens.get({
        ownerUserId: lenderUserId,
        id: claudeTokenId,
      });
      if (token === null) {
        throw new ClaudeTokenNotFoundError({ claudeTokenId });
      }
    }

    const replaced = (row: (typeof this.rows)[number]) =>
      row.agentProfileId === agentProfileId &&
      row.lenderUserId === lenderUserId;
    const before = this.rows.filter(replaced);
    this.rows = [
      ...this.rows.filter((row) => !replaced(row)),
      ...loans.map((loan) => ({ ...loan, agentProfileId, lenderUserId })),
    ];
    return [
      ...new Set(
        [...before, ...loans].map(({ claudeTokenId }) => claudeTokenId),
      ),
    ];
  }

  async listFor(props: {
    claudeTokenIds: readonly string[];
    workspaceId: string;
  }): Promise<Map<string, LentProfile[]>> {
    const listed = new Map<string, LentProfile[]>();
    const ordered = this.rows.toSorted((a, b) =>
      a.agentProfileId.localeCompare(b.agentProfileId),
    );
    for (const row of ordered) {
      const { claudeTokenId, lenderUserId, agentProfileId, pinned } = row;
      const workspaceId = this.profiles.workspaceOf(agentProfileId);
      if (
        props.claudeTokenIds.includes(claudeTokenId) &&
        workspaceId === props.workspaceId &&
        (await this.isMember({ userId: lenderUserId, workspaceId })) &&
        (await this.tokens.find({ id: claudeTokenId })) !== null
      ) {
        listed.set(claudeTokenId, [
          ...(listed.get(claudeTokenId) ?? []),
          { agentProfileId, pinned },
        ]);
      }
    }
    return listed;
  }

  private async isMember(props: {
    userId: string;
    workspaceId: string;
  }): Promise<boolean> {
    return (await this.workspaces.membership(props)) !== null;
  }
}
