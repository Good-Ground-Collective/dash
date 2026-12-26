import { z } from 'zod';

import type { InMemoryAgentProfiles } from '#src/agent-profiles/__tests__/support/in-memory-agent-profiles.ts';
import type { InMemoryClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-tokens.ts';
import type {
  LentClaudeToken,
  LentClaudeTokenRepository,
} from '#src/agent-profiles/repositories/lent-claude-tokens/lent-claude-token-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const inMemoryLentClaudeTokensPropsSchema = z.object({
  tokens: z.custom<InMemoryClaudeTokens>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  profiles: z.custom<Pick<InMemoryAgentProfiles, 'workspaceOf'>>(),
});

interface Loan {
  agentProfileId: string;
  claudeTokenId: string;
  pinned: boolean;
}

/** The tokens on loan, read from tokens held in memory. An agent that `profiles` does not hold is in the founding workspace. There is no transaction to hold them in. */
export class InMemoryLentClaudeTokens implements LentClaudeTokenRepository {
  private readonly tokens: InMemoryClaudeTokens;
  private readonly workspaces: Pick<WorkspaceRepository, 'membership'>;
  private readonly profiles: Pick<InMemoryAgentProfiles, 'workspaceOf'>;
  private readonly loans: Loan[] = [];

  constructor(props: z.input<typeof inMemoryLentClaudeTokensPropsSchema>) {
    const parsed = inMemoryLentClaudeTokensPropsSchema.parse(props);
    this.tokens = parsed.tokens;
    this.workspaces = parsed.workspaces;
    this.profiles = parsed.profiles;
  }

  lend(loan: Loan): void {
    this.loans.push(loan);
  }

  async holdLentTo(props: {
    agentProfileId: string;
    lenderUserId: string;
  }): Promise<LentClaudeToken[]> {
    return this.listLentTo({
      agentProfileIds: [props.agentProfileId],
      lenderUserId: props.lenderUserId,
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
    lenderUserId: string;
  }): Promise<LentClaudeToken[]> {
    const lent: LentClaudeToken[] = [];
    for (const loan of this.loans) {
      const token = await this.tokens.find({ id: loan.claudeTokenId });
      if (
        token?.ownerUserId === props.lenderUserId &&
        props.agentProfileIds.includes(loan.agentProfileId) &&
        (await this.belongs(props.lenderUserId, loan.agentProfileId))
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

  private async belongs(
    userId: string,
    agentProfileId: string,
  ): Promise<boolean> {
    const workspaceId =
      this.profiles.workspaceOf(agentProfileId) ?? foundingWorkspaceId;
    return (await this.workspaces.membership({ userId, workspaceId })) !== null;
  }
}
