import {
  type ReadBudgetReport,
  TrackerRateLimitedError,
} from '@dash/integrations-core';

import type { GithubRateLimit } from '#src/contracts/github-rate-limit/github-rate-limit.ts';

/** Below this many points left in the hour, a read stops so the other reads that share the installation's budget, the tracker's and the activity feed's, still have room. */
const lowBudgetPoints = 500;

/** The points one read has spent and what GitHub said was left after its latest query. */
export class GithubReadBudget {
  private spent = 0;
  private latest: GithubRateLimit | null = null;

  record(rateLimit: GithubRateLimit): void {
    this.spent += rateLimit.cost;
    this.latest = rateLimit;
  }

  /** Stops the read before another query when the last answer left less than `lowBudgetPoints`. */
  assertRoom(): void {
    if (this.latest !== null && this.isLow(this.latest)) {
      throw new TrackerRateLimitedError({
        provider: 'github',
        resetAt: new Date(this.latest.resetAt),
      });
    }
  }

  /** What the finished read tells the reconcile about the budget: its cost, and when to read again if it left too little. */
  report(): ReadBudgetReport {
    const report: ReadBudgetReport = {};
    if (this.latest !== null) {
      report.cost = {
        points: this.spent,
        remaining: this.latest.remaining,
        resetAt: this.latest.resetAt,
      };
      if (this.isLow(this.latest)) {
        report.readAgainAfter = this.latest.resetAt;
      }
    }
    return report;
  }

  private isLow(rateLimit: GithubRateLimit): boolean {
    return rateLimit.remaining < lowBudgetPoints;
  }
}
