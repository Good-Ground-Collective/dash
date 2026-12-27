import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import { agentProfilePeople } from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { InMemoryClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-tokens.ts';
import { InMemoryLentClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-lent-claude-tokens.ts';
import { InMemoryOwnedClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-owned-claude-tokens.ts';
import type { LentClaudeTokenStore } from '#src/agent-profiles/__tests__/support/claude-tokens/lent-claude-token-world.ts';
import { InMemoryAgentProfiles } from '#src/agent-profiles/__tests__/support/in-memory-agent-profiles.ts';
import { FoundingMembers } from '#src/workspaces/__tests__/support/founding-members.ts';
import type { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';

const inMemoryLentClaudeTokenStorePropsSchema = z.object({
  workspaces: z
    .custom<InMemoryWorkspaces>()
    .default(() => FoundingMembers.of(Object.values(agentProfilePeople))),
});

export class InMemoryLentClaudeTokenStore implements LentClaudeTokenStore {
  readonly tokens = new InMemoryClaudeTokens();
  readonly workspaces: InMemoryWorkspaces;
  readonly lent: InMemoryLentClaudeTokens;
  readonly owned: InMemoryOwnedClaudeTokens;

  constructor(
    props: z.input<typeof inMemoryLentClaudeTokenStorePropsSchema> = {},
  ) {
    this.workspaces =
      inMemoryLentClaudeTokenStorePropsSchema.parse(props).workspaces;
    this.lent = new InMemoryLentClaudeTokens({
      tokens: this.tokens,
      workspaces: this.workspaces,
      profiles: new InMemoryAgentProfiles(),
    });
    this.owned = new InMemoryOwnedClaudeTokens({
      tokens: this.tokens,
      workspaces: this.workspaces,
    });
  }

  async addAgent(): Promise<string> {
    return randomUUID();
  }

  async addLoan(loan: {
    agentProfileId: string;
    claudeTokenId: string;
    pinned: boolean;
  }): Promise<void> {
    this.lent.lend(loan);
  }
}
