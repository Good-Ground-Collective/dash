import { z } from 'zod';

import { agentProfilePeople } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { ClaudeTokenFixtures } from '#src/agent-profiles/__tests__/support/claude-tokens/claude-token-fixtures.ts';
import type { ClaudeTokenRepository } from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';
import type { LentClaudeTokenRepository } from '#src/agent-profiles/repositories/lent-claude-tokens/lent-claude-token-repository.ts';
import type { OwnedClaudeTokenRepository } from '#src/agent-profiles/repositories/owned-claude-tokens/owned-claude-token-repository.ts';
import {
  type ClaudeTokenRunReports,
  StoredClaudeTokenRunReports,
} from '#src/agent-profiles/services/claude-token-run-reports/claude-token-run-reports.ts';
import {
  type ClaudeTokenSelection,
  RankedClaudeTokenSelection,
} from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import { SealedClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';

/** Where a world keeps its agents, their tokens and the loans. */
export interface LentClaudeTokenStore {
  tokens: ClaudeTokenRepository;
  lent: LentClaudeTokenRepository;
  owned: OwnedClaudeTokenRepository;
  addAgent(): Promise<string>;
  addLoan(loan: {
    agentProfileId: string;
    claudeTokenId: string;
    lenderUserId: string;
    pinned: boolean;
  }): Promise<void>;
}

export const lentClaudeTokenWorldPropsSchema = z.object({
  store: z.custom<LentClaudeTokenStore>(),
  ownerUserId: z.string().default(agentProfilePeople.ada),
});

/** Agents and the Claude tokens lent to them, one person's unless a loan says otherwise, with the services that choose among and report on those tokens. */
export class LentClaudeTokenWorld {
  readonly tokens: ClaudeTokenRepository;
  readonly selection: ClaudeTokenSelection;
  readonly runReports: ClaudeTokenRunReports;
  readonly announced: { userId: string; claudeTokenId: string }[] = [];
  private readonly store: LentClaudeTokenStore;
  private readonly ownerUserId: string;
  private readonly vault: SealedClaudeTokenVault;

  constructor(props: z.input<typeof lentClaudeTokenWorldPropsSchema>) {
    const parsed = lentClaudeTokenWorldPropsSchema.parse(props);
    this.store = parsed.store;
    this.ownerUserId = parsed.ownerUserId;
    this.tokens = this.store.tokens;
    this.vault = new SealedClaudeTokenVault({
      tokens: this.tokens,
      cipher: ClaudeTokenFixtures.cipher(),
    });
    this.selection = new RankedClaudeTokenSelection({
      lent: this.store.lent,
      owned: this.store.owned,
      vault: this.vault,
    });
    this.runReports = new StoredClaudeTokenRunReports({
      tokens: this.tokens,
      updates: {
        announce: (change) => {
          this.announced.push(change);
        },
      },
    });
  }

  addAgent(): Promise<string> {
    return this.store.addAgent();
  }

  /** Adds a new token of the world's owner, or of `ownerUserId`, lent to no agent. */
  async hold(
    props: { ownerUserId?: string; label?: string } = {},
  ): Promise<string> {
    const { id } = await this.vault.hold({
      ownerUserId: props.ownerUserId ?? this.ownerUserId,
      label: props.label ?? 'Laptop',
      token: 'sk-ant-oat01-test-owned-value-DDDD',
    });
    return id;
  }

  /** Lends the agent a new token of the world's owner, or of `ownerUserId` when another person lends. */
  async lend(props: {
    agentId: string;
    pinned?: boolean;
    ownerUserId?: string;
    label?: string;
  }): Promise<string> {
    const lenderUserId = props.ownerUserId ?? this.ownerUserId;
    const { id } = await this.vault.hold({
      ownerUserId: lenderUserId,
      label: props.label ?? 'Laptop',
      token: 'sk-ant-oat01-test-lent-value-CCCC',
    });
    await this.store.addLoan({
      agentProfileId: props.agentId,
      claudeTokenId: id,
      lenderUserId,
      pinned: props.pinned ?? false,
    });
    return id;
  }
}
