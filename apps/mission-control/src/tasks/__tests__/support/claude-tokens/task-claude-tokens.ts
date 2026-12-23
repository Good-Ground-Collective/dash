import { z } from 'zod';

import { ClaudeTokenFixtures } from '#src/agent-profiles/__tests__/support/claude-tokens/claude-token-fixtures.ts';
import type { ClaudeTokenRepository } from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';
import type {
  ClaudeTokenTransaction,
  LentClaudeTokenRepository,
} from '#src/agent-profiles/repositories/lent-claude-tokens/lent-claude-token-repository.ts';
import {
  type ClaudeTokenReadings,
  StoredClaudeTokenReadings,
} from '#src/agent-profiles/services/claude-token-readings/claude-token-readings.ts';
import {
  type ClaudeTokenSelection,
  LentClaudeTokenSelection,
} from '#src/agent-profiles/services/claude-token-selection/claude-token-selection.ts';
import { SealedClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import {
  type ClaudeTokenWaits,
  SelectionClaudeTokenWaits,
} from '#src/tasks/services/claude-token-waits/claude-token-waits.ts';

/** Where a task world keeps its agents, their tokens and the loans. */
export interface TaskClaudeTokenStore {
  tokens: ClaudeTokenRepository;
  lent: LentClaudeTokenRepository;
  /** A new agent of Ada's, answered by id. */
  addAgent(): Promise<string>;
  addLoan(loan: {
    agentProfileId: string;
    claudeTokenId: string;
    pinned: boolean;
  }): Promise<void>;
}

const taskClaudeTokensPropsSchema = z.object({
  store: z.custom<TaskClaudeTokenStore>(),
});

/** Ada's agents and the Claude tokens she lends them, with the services that choose among and report on those tokens. */
export class TaskClaudeTokens {
  readonly tokens: ClaudeTokenRepository;
  readonly selection: ClaudeTokenSelection;
  readonly waits: ClaudeTokenWaits;
  readonly readings: ClaudeTokenReadings;
  /** The token changes announced to their owners. */
  readonly announced: { userId: string; claudeTokenId: string }[] = [];
  /** What a bench's task queue asks about tokens. */
  readonly queueServices: {
    tokenWaits: ClaudeTokenWaits;
    tokenReadings: ClaudeTokenReadings;
  };
  private readonly store: TaskClaudeTokenStore;
  private readonly vault: SealedClaudeTokenVault;

  constructor(props: z.input<typeof taskClaudeTokensPropsSchema>) {
    this.store = taskClaudeTokensPropsSchema.parse(props).store;
    this.tokens = this.store.tokens;
    this.vault = new SealedClaudeTokenVault({
      tokens: this.tokens,
      cipher: ClaudeTokenFixtures.cipher(),
    });
    this.selection = new LentClaudeTokenSelection({
      lent: this.store.lent,
      vault: this.vault,
    });
    this.waits = new SelectionClaudeTokenWaits({ selection: this.selection });
    this.readings = new StoredClaudeTokenReadings({
      tokens: this.tokens,
      updates: {
        announce: (change) => {
          this.announced.push(change);
        },
      },
    });
    this.queueServices = {
      tokenWaits: this.waits,
      tokenReadings: this.readings,
    };
  }

  addAgent(): Promise<string> {
    return this.store.addAgent();
  }

  /** Lends a new token of Ada's to the agent and answers its id. */
  async lend(props: { agentId: string; pinned?: boolean }): Promise<string> {
    const { id } = await this.vault.hold({
      ownerUserId: taskIds.ada,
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

  /** Chooses as a claim does, for the tasks held in memory, which have no transaction. */
  choose(props: { agentProfileId: string; now: Date }): Promise<string | null> {
    // SAFETY: the in-memory loans never read the transaction they are handed.
    return this.selection.choose({
      ...props,
      transaction: {} as ClaudeTokenTransaction,
    });
  }
}
