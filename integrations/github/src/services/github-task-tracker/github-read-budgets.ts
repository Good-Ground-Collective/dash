import type { ReadBudgetReport } from '@dash/integrations-core';

import { GithubReadBudget } from '#src/services/github-task-tracker/github-read-budget.ts';

/** What one read has spent of the installation's hour and of a person's token's, which GitHub counts apart. */
export class GithubReadBudgets {
  readonly installation = new GithubReadBudget();
  readonly token = new GithubReadBudget();

  /** The installation's cost and remaining budget, and when to read again if the installation's or the token's hour was left nearly spent: the later of the two resets. */
  report(): ReadBudgetReport {
    const report = this.installation.report();
    const readAgainAfter = [report, this.token.report()]
      .flatMap((each) =>
        each.readAgainAfter === undefined ? [] : [each.readAgainAfter],
      )
      .toSorted((left, right) => Date.parse(right) - Date.parse(left))[0];
    return readAgainAfter === undefined
      ? report
      : { ...report, readAgainAfter };
  }
}
