import type { WatchRule } from '#src/github-feed/contracts/watched-checks.ts';

/** Watch rules as a policy is built from them in tests. */
export class WatchRules {
  /** A rule for every repository with each of `patterns`. */
  static everywhere(
    patterns: readonly string[],
  ): Pick<WatchRule, 'repository' | 'pattern'>[] {
    return patterns.map((pattern) => ({ repository: '*', pattern }));
  }
}
