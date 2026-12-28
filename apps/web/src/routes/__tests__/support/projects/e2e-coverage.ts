import { E2eCoverageError } from './e2e-group-errors.ts';

interface Listing {
  projects: readonly string[];
  tests: readonly string[];
}

/** The proof that a run split into groups still runs the whole suite once. */
export class E2eCoverage {
  /**
   * Compares what Playwright lists for the whole suite with what it lists for
   * each group, and fails naming every project and test that the groups would
   * run other than exactly once.
   */
  static verify(suite: Listing, groups: readonly Listing[]): void {
    const problems = [
      ...(suite.tests.length === 0 ? ['the full suite lists no tests'] : []),
      ...E2eCoverage.compare(
        'project',
        suite.projects,
        groups.flatMap(({ projects }) => projects),
      ),
      ...E2eCoverage.compare(
        'test',
        suite.tests,
        groups.flatMap(({ tests }) => tests),
      ),
    ];

    if (problems.length > 0) {
      throw new E2eCoverageError(problems);
    }
  }

  private static compare(
    kind: string,
    expected: readonly string[],
    grouped: readonly string[],
  ): string[] {
    const counts = new Map<string, number>();

    for (const name of grouped) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }

    const known = new Set(expected);

    return [
      ...expected
        .filter((name) => !counts.has(name))
        .map((name) => `${kind} in no group: ${name}`),
      ...[...counts]
        .filter(([, count]) => count > 1)
        .map(([name]) => `${kind} in more than one group: ${name}`),
      ...[...counts.keys()]
        .filter((name) => !known.has(name))
        .map((name) => `${kind} not in the full suite: ${name}`),
    ];
  }
}
