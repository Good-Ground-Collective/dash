import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type { LentClaudeTokenStore } from '#src/agent-profiles/__tests__/support/claude-tokens/lent-claude-token-world.ts';
import { DrizzleAgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import { claudeTokenLoanTable } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loans-table.ts';
import { DrizzleClaudeTokenRepository } from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';
import { DrizzleLentClaudeTokenRepository } from '#src/agent-profiles/repositories/lent-claude-tokens/lent-claude-token-repository.ts';
import { DrizzleOwnedClaudeTokenRepository } from '#src/agent-profiles/repositories/owned-claude-tokens/owned-claude-token-repository.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseTaskClaudeTokensPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DatabaseTaskClaudeTokens implements LentClaudeTokenStore {
  readonly tokens: DrizzleClaudeTokenRepository;
  readonly lent: DrizzleLentClaudeTokenRepository;
  readonly owned: DrizzleOwnedClaudeTokenRepository;
  private readonly database: Database;

  constructor(props: z.input<typeof databaseTaskClaudeTokensPropsSchema>) {
    this.database = databaseTaskClaudeTokensPropsSchema.parse(props).database;
    this.tokens = new DrizzleClaudeTokenRepository({
      database: this.database,
    });
    this.lent = new DrizzleLentClaudeTokenRepository({
      database: this.database,
    });
    this.owned = new DrizzleOwnedClaudeTokenRepository({
      database: this.database,
    });
  }

  async addAgent(): Promise<string> {
    const profiles = new DrizzleAgentProfileRepository({
      database: this.database,
    });
    const { id } = await profiles.create({
      workspaceId: foundingWorkspaceId,
      ownerUserId: taskIds.ada,
      name: `Agent ${randomUUID()}`,
      persona: '',
      personaEnabled: true,
      plugins: [],
    });
    return id;
  }

  async addLoan(loan: {
    agentProfileId: string;
    claudeTokenId: string;
    lenderUserId: string;
    pinned: boolean;
  }): Promise<void> {
    await this.database.system.insert(claudeTokenLoanTable).values(loan);
  }
}
