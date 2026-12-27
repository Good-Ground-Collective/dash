import { z } from 'zod';

import { RunClaudeTokenUnavailableError } from '#src/agent-profiles/errors.ts';
import type { ClaudeTokenRepository } from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';
import type { ClaudeTokenRunReports } from '#src/agent-profiles/services/claude-token-run-reports/claude-token-run-reports.ts';
import type { ClaudeTokenVault } from '#src/agent-profiles/services/claude-token-vault/claude-token-vault.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const checkedRunClaudeTokensPropsSchema = z.object({
  tokens: z.custom<Pick<ClaudeTokenRepository, 'find'>>(),
  claudeTokens: z.custom<Pick<ClaudeTokenVault, 'open'>>(),
  tokenRunReports: z.custom<Pick<ClaudeTokenRunReports, 'markBroken'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

const unopenableTokenReason =
  'Mission Control can no longer open this token. Add it again.';

/** The Claude token a run draws on. */
export interface RunClaudeToken {
  tokenId: string;
  token: string;
}

export interface RunClaudeTokens {
  /**
   * The token `claudeTokenId` for a run `starterUserId` started in `workspaceId`, claimed at
   * `claimedAt`. Throws `RunClaudeTokenUnavailableError` when that token is gone, broken, not
   * the starter's or no longer opens, marking it broken in the last case, and when the starter
   * has left the workspace.
   */
  open(props: {
    workspaceId: string;
    starterUserId: string;
    claudeTokenId: string | null;
    claimedAt: Date;
  }): Promise<RunClaudeToken>;
}

/** Releases a stored token only while it is still usable and still the starter's. */
export class CheckedRunClaudeTokens implements RunClaudeTokens {
  private readonly tokens: Pick<ClaudeTokenRepository, 'find'>;
  private readonly claudeTokens: Pick<ClaudeTokenVault, 'open'>;
  private readonly tokenRunReports: Pick<ClaudeTokenRunReports, 'markBroken'>;
  private readonly workspaces: Pick<WorkspaceRepository, 'membership'>;

  constructor(props: z.input<typeof checkedRunClaudeTokensPropsSchema>) {
    const parsed = checkedRunClaudeTokensPropsSchema.parse(props);
    this.tokens = parsed.tokens;
    this.claudeTokens = parsed.claudeTokens;
    this.tokenRunReports = parsed.tokenRunReports;
    this.workspaces = parsed.workspaces;
  }

  async open(props: {
    workspaceId: string;
    starterUserId: string;
    claudeTokenId: string | null;
    claimedAt: Date;
  }): Promise<RunClaudeToken> {
    const { claudeTokenId, claimedAt } = props;
    if (claudeTokenId === null) {
      throw new RunClaudeTokenUnavailableError();
    }
    const stored = await this.tokens.find({ id: claudeTokenId });
    if (
      stored === null ||
      stored.brokenAt !== null ||
      stored.ownerUserId !== props.starterUserId
    ) {
      throw new RunClaudeTokenUnavailableError();
    }
    const membership = await this.workspaces.membership({
      userId: props.starterUserId,
      workspaceId: props.workspaceId,
    });
    if (membership === null) {
      throw new RunClaudeTokenUnavailableError();
    }

    const token = await this.claudeTokens.open({ id: claudeTokenId });
    if (token === null) {
      await this.tokenRunReports.markBroken({
        claudeTokenId,
        reason: unopenableTokenReason,
        at: new Date(),
        claimedAt,
      });
      throw new RunClaudeTokenUnavailableError();
    }
    return { tokenId: claudeTokenId, token };
  }
}
