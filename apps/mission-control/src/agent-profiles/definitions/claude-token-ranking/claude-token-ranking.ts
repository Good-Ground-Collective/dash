import type { rateLimitStatuses } from '#src/agent-profiles/contracts/claude-tokens.ts';

/** What a lent token's standing in the choice is judged on. */
export interface ClaudeTokenCandidate {
  id: string;
  pinned: boolean;
  brokenAt: Date | null;
  fiveHourUtilization: number | null;
  /** After a rejection by another limit, this is that limit's reset. */
  fiveHourResetsAt: Date | null;
  rateLimitStatus: (typeof rateLimitStatuses)[number] | null;
  lastUsedAt: Date | null;
}

/**
 * Which of an agent's tokens a run draws on. A broken token is never picked. The pinned token wins, even while it is rejected and another has room, so the owner's pin is never passed over for having reached a limit; otherwise the one with the most of its five-hour window left does, and of equals the one used longest ago.
 */
export class ClaudeTokenRanking {
  static pick<Candidate extends ClaudeTokenCandidate>(
    candidates: readonly Candidate[],
    now: Date,
  ): Candidate | null {
    const usable = candidates.filter(
      (candidate) => candidate.brokenAt === null,
    );
    const [best] = usable.toSorted(
      (left, right) =>
        Number(right.pinned) - Number(left.pinned) ||
        ClaudeTokenRanking.headroom(right, now) -
          ClaudeTokenRanking.headroom(left, now) ||
        ClaudeTokenRanking.lastUse(left) - ClaudeTokenRanking.lastUse(right) ||
        left.id.localeCompare(right.id),
    );
    return best ?? null;
  }

  /** The share of the window left, from 0 to 1. A window that has reset, or was never read, is all left. A rejected token has none until it resets. */
  private static headroom(token: ClaudeTokenCandidate, now: Date): number {
    if (token.fiveHourResetsAt !== null && token.fiveHourResetsAt < now) {
      return 1;
    }
    if (token.rateLimitStatus === 'rejected') {
      return 0;
    }
    return 1 - (token.fiveHourUtilization ?? 0);
  }

  private static lastUse(token: ClaudeTokenCandidate): number {
    return token.lastUsedAt?.getTime() ?? 0;
  }
}
