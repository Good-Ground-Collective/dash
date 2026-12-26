import type { rateLimitStatuses } from '#src/agent-profiles/contracts/claude-tokens.ts';

/** What a token's standing in the choice is judged on. */
export interface ClaudeTokenCandidate {
  id: string;
  pinned: boolean;
  brokenAt: Date | null;
  fiveHourUtilization: number | null;
  /** After a rejection by another limit, this is that limit's reset. */
  fiveHourResetsAt: Date | null;
  rateLimitStatus: (typeof rateLimitStatuses)[number] | null;
  /** A rejection that names no reset is held for five hours from this time. */
  observedAt: Date | null;
  lastUsedAt: Date | null;
}

/**
 * Which of the tokens open to it a run draws on: those lent to its agent, or its starter's own, none of which is pinned. A broken token is never picked, nor is the pinned one while it is rejected: it can run nothing until it resets, so another token stands in, and with none the run waits. Otherwise the pinned token wins; without it the one with the most of its five-hour window left does, and of equals the one used longest ago.
 */
export class ClaudeTokenRanking {
  /** A five-hour window, the longest a rejection that names no reset is held. */
  private static readonly UNNAMED_RESET_AFTER_MS = 5 * 60 * 60 * 1000;

  static pick<Candidate extends ClaudeTokenCandidate>(
    candidates: readonly Candidate[],
    now: Date,
  ): Candidate | null {
    const usable = candidates.filter(
      (candidate) =>
        candidate.brokenAt === null &&
        !(candidate.pinned && ClaudeTokenRanking.isRejected(candidate, now)),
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

  /** Where a token's five-hour window stands at `now`, by the same rules `pick` ranks with. */
  static standing(token: ClaudeTokenCandidate, now: Date) {
    return {
      rejected: ClaudeTokenRanking.isRejected(token, now),
      headroom: ClaudeTokenRanking.headroom(token, now),
      resetsAt: ClaudeTokenRanking.hasReset(token, now)
        ? null
        : ClaudeTokenRanking.resetsAt(token),
    } satisfies {
      rejected: boolean;
      headroom: number;
      resetsAt: Date | null;
    };
  }

  /** A rejection holds until its reset has passed. */
  private static isRejected(token: ClaudeTokenCandidate, now: Date): boolean {
    return (
      token.rateLimitStatus === 'rejected' &&
      !ClaudeTokenRanking.hasReset(token, now)
    );
  }

  private static hasReset(token: ClaudeTokenCandidate, now: Date): boolean {
    const resetsAt = ClaudeTokenRanking.resetsAt(token);
    return resetsAt !== null && resetsAt < now;
  }

  /**
   * The reset the reading names. A rejection that names none is taken to reset five hours after it
   * was seen, since a token nothing runs on gets no later reading.
   */
  private static resetsAt(token: ClaudeTokenCandidate): Date | null {
    if (
      token.fiveHourResetsAt !== null ||
      token.rateLimitStatus !== 'rejected' ||
      token.observedAt === null
    ) {
      return token.fiveHourResetsAt;
    }
    return new Date(
      token.observedAt.getTime() + ClaudeTokenRanking.UNNAMED_RESET_AFTER_MS,
    );
  }

  /** The share of the window left, from 0 to 1. A window that has reset, or was never read, is all left. A rejected token has none until it resets. */
  private static headroom(token: ClaudeTokenCandidate, now: Date): number {
    if (ClaudeTokenRanking.hasReset(token, now)) {
      return 1;
    }
    if (ClaudeTokenRanking.isRejected(token, now)) {
      return 0;
    }
    return 1 - (token.fiveHourUtilization ?? 0);
  }

  private static lastUse(token: ClaudeTokenCandidate): number {
    return token.lastUsedAt?.getTime() ?? 0;
  }
}
