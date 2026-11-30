import { z } from 'zod';

export const jiraIssueKeySchema = z
  .string()
  .regex(/^[A-Z][A-Z\d_]*-\d+$/u, 'Expected a Jira issue key such as DL-10');

/** The issue fields Dash shows, and nothing else, so Jira sends small pages. */
export const jiraSearchFields = [
  'summary',
  'issuetype',
  'status',
  'assignee',
  'priority',
  'duedate',
  'parent',
  'updated',
] as const;

/** The JQL Dash sends. Every key is a followed key or one Jira returned, and both are checked with `jiraIssueKeySchema`, so none needs quoting. */
export class JiraSearchQueries {
  static byKeys(keys: readonly string[]): string {
    return `key in (${keys.join(', ')}) ORDER BY key ASC`;
  }

  /** Epics a JPD idea is implemented by, through the "Polaris work item link". */
  static implementedBy(ideaKey: string): string {
    return `issue in linkedIssues(${ideaKey}, "is implemented by") ORDER BY key ASC`;
  }

  /** Children of the epics, in the order the board ranks them. */
  static childrenOf(epicKeys: readonly string[]): string {
    return `parent in (${epicKeys.join(', ')}) ORDER BY Rank ASC`;
  }

  /** The open issues assigned to the account the credentials act as that are due by the end of this week, so overdue ones are included. Ordered so a capped read keeps the earliest due. */
  static assignedDueThisWeek(): string {
    return 'assignee = currentUser() AND statusCategory != Done AND duedate <= endOfWeek() ORDER BY duedate ASC, key ASC';
  }
}
