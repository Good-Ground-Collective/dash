import { z } from 'zod';

import { agentProfileOwners } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { ClaudeTokenFixtures } from '#src/agent-profiles/__tests__/support/claude-tokens/claude-token-fixtures.ts';
import type { ClaudeTokenRepository } from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';
import type { LentClaudeTokenRepository } from '#src/agent-profiles/repositories/lent-claude-tokens/lent-claude-token-repository.ts';
import {
  type ClaudeTokenRunReports,
  StoredClaudeTokenRunReports,
} from '#src/agent-profiles/services/claude-token-run-reports/claude-token-run-reports.ts';
import {
  type ClaudeTokenSelection,
  LentClaudeTokenSelection,
} from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import { SealedClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';

/** Where a world keeps its agents, their tokens and the loans. */
export interface LentClaudeTokenStore {
  tokens: ClaudeTokenRepository;
  lent: LentClaudeTokenRepository;
  /** A new agent of the owner's, answered by id. */
  addAgent(): Promise<string>;
  addLoan(loan: {
    agentProfileId: string;
    claudeTokenId: string;
    pinned: boolean;
  }): Promise<void>;
}

export const lentClaudeTokenWorldPropsSchema = z.object({
  store: z.custom<LentClaudeTokenStore>(),
  ownerUserId: z.string().default(agentProfileOwners.ada),
});

/** One owner's agents and the Claude tokens lent to them, with the services that choose among and report on those tokens. */
export class LentClaudeTokenWorld {
  readonly tokens: ClaudeTokenRepository;
  readonly selection: ClaudeTokenSelection;
  readonly runReports: ClaudeTokenRunReports;
  /** The token changes announced to their owners. */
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
    this.selection = new LentClaudeTokenSelection({
      lent: this.store.lent,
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

  /** Lends a new token to the agent and answers its id. */
  async lend(props: { agentId: string; pinned?: boolean }): Promise<string> {
    const { id } = await this.vault.hold({
      ownerUserId: this.ownerUserId,
      label: 'Laptop',
      token: 'sk-ant-oat01-test-lent-value-CCCC',
    });
    await this.store.addLoan({
      agentProfileId: props.agentId,
      claudeTokenId: id,
      pinned: props.pinned ?? false,
    });
    return id;
  }
}
