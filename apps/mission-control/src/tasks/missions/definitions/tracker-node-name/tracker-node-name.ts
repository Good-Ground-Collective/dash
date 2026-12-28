import { GithubIssueReference } from '#src/tasks/missions/definitions/github-issue-reference/github-issue-reference.ts';

/** How a readiness detail names an initiative, epic or ticket. */
export class TrackerNodeName {
  /** `owner/name#number`, or the title where the URL names no GitHub issue. */
  static of(node: { url: string; title: string }): string {
    const issue = GithubIssueReference.of(node.url);
    return issue === null ? node.title : `${issue.repository}#${issue.number}`;
  }
}
