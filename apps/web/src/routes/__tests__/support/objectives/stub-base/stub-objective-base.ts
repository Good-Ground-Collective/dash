import type { StubObjective } from '#support/objectives/stub-objective-types.ts';

/** The blank stub objective every populated tracker entry starts from. */
export class StubObjectiveBase {
  static readonly REPO = 'https://github.com/acme-labs/api';

  /** An open objective with nothing set, linked to issue `issue` of the stub repository, or to the repository itself when `issue` is null. */
  static of(id: string, title: string, issue: number | null): StubObjective {
    return {
      id,
      title,
      url:
        issue === null
          ? StubObjectiveBase.REPO
          : `${StubObjectiveBase.REPO}/issues/${issue}`,
      closed: false,
      priority: null,
      dueDate: null,
      progress: null,
      update: null,
      next: null,
      hints: [],
    };
  }
}
