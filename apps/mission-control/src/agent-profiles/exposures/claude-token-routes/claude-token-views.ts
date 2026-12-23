import type { ClaudeTokenView } from '#src/agent-profiles/contracts/claude-tokens.ts';
import type { OwnedClaudeToken } from '#src/agent-profiles/services/owned-claude-tokens/owned-claude-tokens.ts';

/** A Claude token as its routes answer it, which never includes its value. */
export class ClaudeTokenViews {
  static of(token: OwnedClaudeToken): ClaudeTokenView {
    return {
      id: token.id,
      label: token.label,
      lastFour: token.lastFour,
      broken: token.brokenAt !== null,
      brokenReason: token.brokenReason,
      fiveHour:
        token.observedAt === null
          ? null
          : {
              utilization: token.fiveHourUtilization,
              resetsAt: token.fiveHourResetsAt?.toISOString() ?? null,
              status: token.rateLimitStatus,
              observedAt: token.observedAt.toISOString(),
            },
      lastUsedAt: token.lastUsedAt?.toISOString() ?? null,
      lentTo: token.lentTo,
    };
  }
}
