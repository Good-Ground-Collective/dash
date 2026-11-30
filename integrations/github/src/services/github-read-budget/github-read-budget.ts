import {
  type ReadBudgetReport,
  TrackerRateLimitedError,
} from '@dash/integrations-core';

import {
  type GithubRateLimit,
  githubRateLimitDataSchema,
} from '#src/contracts/github-rate-limit/github-rate-limit.ts';
import { GithubRateLimitedError } from '#src/errors.ts';
import type { GraphqlCall } from '#src/services/github-graphql/github-graphql.ts';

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

  /** Counts each query's points, and refuses to send one when the last answer left too little of the hour. */
  meter(call: GraphqlCall): GraphqlCall {
    return async (query) => {
      this.assertRoom();
      const data = await call(query);
      this.record(githubRateLimitDataSchema.parse(data).rateLimit);
      return data;
    };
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

  /** Runs `read`, turning GitHub's refusal because a token's hour is spent into the `TrackerRateLimitedError` every tracker and feed read reports. */
  static async translated<Result>(
    read: () => Promise<Result>,
  ): Promise<Result> {
    try {
      return await read();
    } catch (thrown) {
      if (thrown instanceof GithubRateLimitedError) {
        throw new TrackerRateLimitedError({
          provider: 'github',
          resetAt: thrown.resetAt,
          cause: thrown,
        });
      }
      throw thrown;
    }
  }
}
