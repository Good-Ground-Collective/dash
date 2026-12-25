import type { JiraIssue } from '#src/contracts/jira-search-response.ts';

const blockingTypeName = 'blocks';
const blockingInwardText = 'is blocked by';

type JiraIssueLinkType = JiraIssue['fields']['issueLinks'][number]['type'];

/**
 * Which of an issue's links say it is blocked. A link type blocks when it is named "Blocks" or its
 * inward text is "is blocked by", ignoring case, so a site that renamed the type still counts.
 */
export class JiraBlockerReader {
  /**
   * The ids of the issues that block this one, each once: the inward end of every blocking link.
   * An outward end is an issue this one blocks, so it is read from that issue's own links.
   */
  static blockersOf(issue: JiraIssue): string[] {
    const blockers = issue.fields.issueLinks
      .filter(({ type }) => JiraBlockerReader.isBlocking(type))
      .flatMap(({ inwardIssue }) =>
        inwardIssue === undefined ? [] : [inwardIssue.id],
      );
    return [...new Set(blockers)];
  }

  private static isBlocking(type: JiraIssueLinkType): boolean {
    return (
      type.name.toLowerCase() === blockingTypeName ||
      type.inward.toLowerCase() === blockingInwardText
    );
  }
}
