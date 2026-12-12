import type { JiraEngineerFieldIds } from '#src/contracts/jira-engineer-reader.ts';

/** Chooses the fields idea and epic searches ask for beyond the slim list. */
export class JiraObjectiveSearchFields {
  /** The description, the issue links that find an epic's idea, and the engineer fields Jira holds. */
  static of(ids: JiraEngineerFieldIds): string[] {
    return [
      'description',
      'issuelinks',
      ...[ids.idea, ids.epic].filter((id) => id !== undefined),
    ];
  }
}
