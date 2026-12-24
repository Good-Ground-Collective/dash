import type { ClaudeTokenRanking } from '#src/agent-profiles/definitions/claude-token-ranking/claude-token-ranking.ts';

/** How a token a run would draw on stands, named as its owner labelled it. */
export type ClaudeTokenStanding = { label: string } & ReturnType<
  typeof ClaudeTokenRanking.standing
>;
