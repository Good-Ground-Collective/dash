import { z } from 'zod';

import type { ClaudeTokenStanding } from '#src/agent-profiles/contracts/claude-token-standing.ts';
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

/** The Claude token an agent's run draws on. A run may use only tokens of the person who started it, `starterUserId`, so nobody's run spends a colleague's. Such a token is usable while it is lent to the agent by a starter who is still in the agent's workspace, is not broken and still opens, except that a pinned one is not while it is rejected. */
export interface ClaudeTokenSelection {
  /** Picks the agent's token and notes it was used at `now`, both within `transaction`. Null, with nothing noted, when no token is usable. `preferredTokenId` wins while it is usable; a rejected one is not. */
  choose(props: {
    transaction: Transaction;
    agentProfileId: string;
    starterUserId: string;
    preferredTokenId?: string | null;
    now: Date;
  }): Promise<string | null>;
  /** Whether the token is the starter's and on loan to the agent, usable or not. */
  isLent(props: {
    agentProfileId: string;
    starterUserId: string;
    claudeTokenId: string;
  }): Promise<boolean>;
  agentsWithUsableToken(props: {
    agentProfileIds: readonly string[];
    starterUserId: string;
    now: Date;
  }): Promise<ReadonlySet<string>>;
  /**
   * How `claudeTokenId`, or else the token `choose` would pick, stands at `now`, noting no use.
   * When the only usable tokens are pinned and rejected, `choose` picks none and this answers one
   * of them, so its reset can be named. Null when the token asked for, or every token, is not
   * the starter's, is not lent to the agent, is broken or no longer opens.
   */
  standingFor(props: {
    agentProfileId: string;
    starterUserId: string;
    claudeTokenId?: string | undefined;
    now: Date;
  }): Promise<ClaudeTokenStanding | null>;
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
    starterUserId: string;
    preferredTokenId?: string | null;
    now: Date;
  }): Promise<string | null> {
    const lent = await this.lent.holdLentTo({
      transaction: props.transaction,
      agentProfileId: props.agentProfileId,
      lenderUserId: props.starterUserId,
    });
    const preferred = lent
      .filter((token) => token.id === props.preferredTokenId)
      .map((token) => ({ ...token, pinned: true }));
    const picked =
      this.pick(preferred, props.now) ?? this.pick(lent, props.now);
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

  async isLent(props: {
    agentProfileId: string;
    starterUserId: string;
    claudeTokenId: string;
  }): Promise<boolean> {
    const lent = await this.lent.listLentTo({
      agentProfileIds: [props.agentProfileId],
      lenderUserId: props.starterUserId,
    });
    return lent.some((token) => token.id === props.claudeTokenId);
  }

  async agentsWithUsableToken(props: {
    agentProfileIds: readonly string[];
    starterUserId: string;
    now: Date;
  }): Promise<ReadonlySet<string>> {
    const lent = await this.lent.listLentTo({
      agentProfileIds: props.agentProfileIds,
      lenderUserId: props.starterUserId,
    });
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

  async standingFor(props: {
    agentProfileId: string;
    starterUserId: string;
    claudeTokenId?: string | undefined;
    now: Date;
  }): Promise<ClaudeTokenStanding | null> {
    const lent = await this.lent.listLentTo({
      agentProfileIds: [props.agentProfileId],
      lenderUserId: props.starterUserId,
    });

    const usable = lent.filter(
      (token) => token.brokenAt === null && this.vault.canOpen(token),
    );

    const token =
      props.claudeTokenId === undefined
        ? (ClaudeTokenRanking.pick(usable, props.now) ?? usable[0])
        : usable.find(({ id }) => id === props.claudeTokenId);

    return token === undefined
      ? null
      : {
          label: token.label,
          ...ClaudeTokenRanking.standing(token, props.now),
        };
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
