import { z } from 'zod';

import type { InMemoryClaudeTokens } from '#src/agent-profiles/__tests__/support/claude-tokens/in-memory-claude-tokens.ts';
import type {
  OwnedClaudeToken,
  OwnedClaudeTokenRepository,
} from '#src/agent-profiles/repositories/owned-claude-tokens/owned-claude-token-repository.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const inMemoryOwnedClaudeTokensPropsSchema = z.object({
  tokens: z.custom<InMemoryClaudeTokens>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/** People's own tokens, read from tokens held in memory. There is no transaction to hold them in. */
export class InMemoryOwnedClaudeTokens implements OwnedClaudeTokenRepository {
  private readonly tokens: InMemoryClaudeTokens;
  private readonly workspaces: Pick<WorkspaceRepository, 'membership'>;

  constructor(props: z.input<typeof inMemoryOwnedClaudeTokensPropsSchema>) {
    const parsed = inMemoryOwnedClaudeTokensPropsSchema.parse(props);
    this.tokens = parsed.tokens;
    this.workspaces = parsed.workspaces;
  }

  async holdOwnedBy(props: {
    ownerUserId: string;
    workspaceId: string;
  }): Promise<OwnedClaudeToken[]> {
    return this.listOwnedBy({
      ownerUserIds: [props.ownerUserId],
      workspaceId: props.workspaceId,
    });
  }

  async listOwnedBy(props: {
    ownerUserIds: readonly string[];
    workspaceId: string;
  }): Promise<OwnedClaudeToken[]> {
    const owned = await Promise.all(
      props.ownerUserIds.map(async (userId) => {
        const membership = await this.workspaces.membership({
          userId,
          workspaceId: props.workspaceId,
        });
        return membership === null
          ? []
          : this.tokens.list({ ownerUserId: userId });
      }),
    );
    return owned.flat();
  }

  async markUsed(props: { claudeTokenId: string; at: Date }): Promise<void> {
    this.tokens.record({
      id: props.claudeTokenId,
      changes: { lastUsedAt: props.at },
    });
  }
}
