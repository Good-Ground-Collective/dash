import { z } from 'zod';

import type { ClaudeTokenStanding } from '#src/agent-profiles/contracts/claude-token-standing.ts';
import {
  type ClaudeTokenCandidate,
  ClaudeTokenRanking,
} from '#src/agent-profiles/definitions/claude-token-ranking/claude-token-ranking.ts';
import type { LentClaudeTokenRepository } from '#src/agent-profiles/repositories/lent-claude-tokens/lent-claude-token-repository.ts';
import type {
  OwnedClaudeToken,
  OwnedClaudeTokenRepository,
} from '#src/agent-profiles/repositories/owned-claude-tokens/owned-claude-token-repository.ts';
import type { Transaction } from '#src/platform/services/database/database.ts';
import type { ClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';

const rankedClaudeTokenSelectionPropsSchema = z.object({
  lent: z.custom<LentClaudeTokenRepository>(),
  owned: z.custom<OwnedClaudeTokenRepository>(),
  vault: z.custom<Pick<ClaudeTokenVault, 'canOpen'>>(),
});

/** The Claude token a run draws on. A run may use only tokens of the person who started it, `starterUserId`, so nobody's run spends a colleague's. The run of a task with no agent draws on any of the starter's own tokens while they are still a member of the task's workspace, it is not broken and it still opens; loans play no part (`chooseOwn` and `ownUsable`). For an agent's run, a token is usable while it is lent to the agent by a starter who is still in the agent's workspace, is not broken and still opens, except that a pinned one is not while it is rejected. */
export interface ClaudeTokenSelection {
  /** Picks the agent's token and notes it was used at `now`, both within `transaction`. Null, with nothing noted, when no token is usable. `preferredTokenId` wins while it is usable; a rejected one is not. */
  choose(props: {
    transaction: Transaction;
    agentProfileId: string;
    starterUserId: string;
    preferredTokenId?: string | null;
    now: Date;
  }): Promise<string | null>;
  /** Picks the starter's own token for a task with no agent in `workspaceId`, the one with the most headroom, then the one used longest ago, and notes it was used at `now`, both within `transaction`. Null, with nothing noted, when the starter has none that is usable or has left the workspace. A rejected token has no headroom but is still picked when no other is left. */
  chooseOwn(props: {
    transaction: Transaction;
    starterUserId: string;
    workspaceId: string;
    now: Date;
  }): Promise<string | null>;
  /** Those of the starters `chooseOwn` would pick a token for in the workspace at `now`, noting no use. */
  ownUsable(props: {
    starterUserIds: readonly string[];
    workspaceId: string;
    now: Date;
  }): Promise<ReadonlySet<string>>;
  /** Whether the token is the starter's and on loan to the agent, usable or not. */
  isLent(props: {
    workspaceId: string;
    agentProfileId: string;
    starterUserId: string;
    claudeTokenId: string;
  }): Promise<boolean>;
  agentsWithUsableToken(props: {
    workspaceId: string;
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
    workspaceId: string;
    agentProfileId: string;
    starterUserId: string;
    claudeTokenId?: string | undefined;
    now: Date;
  }): Promise<ClaudeTokenStanding | null>;
}

export class RankedClaudeTokenSelection implements ClaudeTokenSelection {
  private readonly lent: LentClaudeTokenRepository;
  private readonly owned: OwnedClaudeTokenRepository;
  private readonly vault: Pick<ClaudeTokenVault, 'canOpen'>;

  constructor(props: z.input<typeof rankedClaudeTokenSelectionPropsSchema>) {
    const parsed = rankedClaudeTokenSelectionPropsSchema.parse(props);
    this.lent = parsed.lent;
    this.owned = parsed.owned;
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
    await this.owned.markUsed({
      transaction: props.transaction,
      claudeTokenId: picked.id,
      at: props.now,
    });
    return picked.id;
  }

  async chooseOwn(props: {
    transaction: Transaction;
    starterUserId: string;
    workspaceId: string;
    now: Date;
  }): Promise<string | null> {
    const own = await this.owned.holdOwnedBy({
      transaction: props.transaction,
      ownerUserId: props.starterUserId,
      workspaceId: props.workspaceId,
    });
    const picked = this.pickOwn(own, props.now);
    if (picked === null) {
      return null;
    }
    await this.owned.markUsed({
      transaction: props.transaction,
      claudeTokenId: picked.id,
      at: props.now,
    });
    return picked.id;
  }

  async ownUsable(props: {
    starterUserIds: readonly string[];
    workspaceId: string;
    now: Date;
  }): Promise<ReadonlySet<string>> {
    const own = await this.owned.listOwnedBy({
      ownerUserIds: props.starterUserIds,
      workspaceId: props.workspaceId,
    });
    return new Set(
      props.starterUserIds.filter(
        (starterUserId) =>
          this.pickOwn(
            own.filter((token) => token.ownerUserId === starterUserId),
            props.now,
          ) !== null,
      ),
    );
  }

  async isLent(props: {
    workspaceId: string;
    agentProfileId: string;
    starterUserId: string;
    claudeTokenId: string;
  }): Promise<boolean> {
    const lent = await this.lent.listLentTo({
      workspaceId: props.workspaceId,
      agentProfileIds: [props.agentProfileId],
      lenderUserId: props.starterUserId,
    });
    return lent.some((token) => token.id === props.claudeTokenId);
  }

  async agentsWithUsableToken(props: {
    workspaceId: string;
    agentProfileIds: readonly string[];
    starterUserId: string;
    now: Date;
  }): Promise<ReadonlySet<string>> {
    const lent = await this.lent.listLentTo({
      workspaceId: props.workspaceId,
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
    workspaceId: string;
    agentProfileId: string;
    starterUserId: string;
    claudeTokenId?: string | undefined;
    now: Date;
  }): Promise<ClaudeTokenStanding | null> {
    const lent = await this.lent.listLentTo({
      workspaceId: props.workspaceId,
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

  private pickOwn(
    own: readonly OwnedClaudeToken[],
    now: Date,
  ): ClaudeTokenCandidate | null {
    return this.pick(
      own.map((token) => ({ ...token, pinned: false })),
      now,
    );
  }

  private pick<Token extends ClaudeTokenCandidate & { sealedToken: string }>(
    tokens: readonly Token[],
    now: Date,
  ): Token | null {
    return ClaudeTokenRanking.pick(
      tokens.filter((token) => this.vault.canOpen(token)),
      now,
    );
  }
}
