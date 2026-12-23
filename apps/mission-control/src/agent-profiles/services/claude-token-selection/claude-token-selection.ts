import { z } from 'zod';

import { ClaudeTokenRanking } from '#src/agent-profiles/definitions/claude-token-ranking/claude-token-ranking.ts';
import type {
  LentClaudeToken,
  LentClaudeTokenRepository,
} from '#src/agent-profiles/repositories/lent-claude-tokens/lent-claude-token-repository.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';
import type { ClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';

const lentClaudeTokenSelectionPropsSchema = z.object({
  lent: z.custom<LentClaudeTokenRepository>(),
  vault: z.custom<Pick<ClaudeTokenVault, 'canOpen'>>(),
});

/** The Claude token an agent's run draws on. A token is usable while it is lent to the agent, is not broken and still opens, except that a pinned one is not while it is rejected. */
export interface ClaudeTokenSelection {
  /** Picks the agent's token and notes it was used at `now`, both within `transaction`. Null, with nothing noted, when no token is usable. */
  choose(props: {
    transaction: Transaction;
    agentProfileId: string;
    now: Date;
  }): Promise<string | null>;
  /** Which of these agents have a usable token at all. */
  agentsWithUsableToken(props: {
    agentProfileIds: readonly string[];
    now: Date;
  }): Promise<ReadonlySet<string>>;
}

export class LentClaudeTokenSelection implements ClaudeTokenSelection {
  private readonly lent: LentClaudeTokenRepository;
  private readonly vault: Pick<ClaudeTokenVault, 'canOpen'>;

  constructor(props: z.input<typeof lentClaudeTokenSelectionPropsSchema>) {
    const parsed = lentClaudeTokenSelectionPropsSchema.parse(props);
    this.lent = parsed.lent;
    this.vault = parsed.vault;
  }

  async choose(props: {
    transaction: Transaction;
    agentProfileId: string;
    now: Date;
  }): Promise<string | null> {
    const picked = this.pick(await this.lent.holdLentTo(props), props.now);
    if (picked === null) {
      return null;
    }
    await this.lent.markUsed({
      transaction: props.transaction,
      claudeTokenId: picked.id,
      at: props.now,
    });
    return picked.id;
  }

  async agentsWithUsableToken(props: {
    agentProfileIds: readonly string[];
    now: Date;
  }): Promise<ReadonlySet<string>> {
    const lent = await this.lent.listLentTo(props);
    return new Set(
      props.agentProfileIds.filter(
        (agentProfileId) =>
          this.pick(
            lent.filter((token) => token.agentProfileId === agentProfileId),
            props.now,
          ) !== null,
      ),
    );
  }

  private pick(
    lent: readonly LentClaudeToken[],
    now: Date,
  ): LentClaudeToken | null {
    return ClaudeTokenRanking.pick(
      lent.filter((token) => this.vault.canOpen(token)),
      now,
    );
  }
}
