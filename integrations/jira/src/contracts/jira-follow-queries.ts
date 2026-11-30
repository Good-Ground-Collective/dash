import { jiraIssueKeySchema } from '#src/contracts/jira-search-queries.ts';

const ideasAndEpics = 'issuetype in (Idea, Epic)';
const maxWords = 6;

/** The JQL that finds ideas and epics to follow. Typed words become quoted prefix terms made only of letters and digits, so nothing a person types can change the query. */
export class JiraFollowQueries {
  /**
   * A key such as `acme-12` finds that issue. Anything else finds the ideas and epics whose
   * summary contains every word, each as the start of a word, the most recently changed first.
   */
  static matching(text: string): string {
    const typed = text.trim().toUpperCase();
    if (jiraIssueKeySchema.safeParse(typed).success) {
      return `${ideasAndEpics} AND key = ${typed}`;
    }

    const words = text.match(/[\p{L}\p{N}]+/gu)?.slice(0, maxWords) ?? [];
    const summaryTerms = words.map((word) => `summary ~ "${word}*"`);
    return (
      [ideasAndEpics, ...summaryTerms].join(' AND ') + ' ORDER BY updated DESC'
    );
  }
}
