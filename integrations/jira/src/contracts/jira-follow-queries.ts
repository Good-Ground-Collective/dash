import { jiraIssueKeySchema } from '#src/contracts/jira-search-queries.ts';

const ideasAndEpics = 'issuetype in (Idea, Epic)';
const epics = 'issuetype = Epic';
const maxWords = 6;

/** The JQL that finds ideas and epics to follow. Typed words become quoted prefix terms made only of letters and digits, so nothing a person types can change the query. */
export class JiraFollowQueries {
  /**
   * A key such as `acme-12` finds that issue. Anything else finds the ideas and epics whose
   * summary contains every word, each as the start of a word, the most recently changed first.
   */
  static matching(text: string): string {
    return JiraFollowQueries.build({ text, kinds: ideasAndEpics });
  }

  /** The same search over epics only, for a site that has no Idea issue type. */
  static epicsMatching(text: string): string {
    return JiraFollowQueries.build({ text, kinds: epics });
  }

  /** Whether `matching` reads the text as an issue key. */
  static isKey(text: string): boolean {
    return jiraIssueKeySchema.safeParse(text.trim().toUpperCase()).success;
  }

  private static build(props: { text: string; kinds: string }): string {
    if (JiraFollowQueries.isKey(props.text)) {
      return `${props.kinds} AND key = ${props.text.trim().toUpperCase()}`;
    }

    const words = props.text.match(/[\p{L}\p{N}]+/gu)?.slice(0, maxWords) ?? [];
    const summaryTerms = words.map((word) => `summary ~ "${word}*"`);
    return (
      [props.kinds, ...summaryTerms].join(' AND ') + ' ORDER BY updated DESC'
    );
  }
}
