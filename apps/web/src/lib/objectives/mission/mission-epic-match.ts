import { QualifiedIssueId } from '#lib/objectives/mission/qualified-issue-id.ts';

/** Which epic an epic id from the mission status names. */
export class MissionEpicMatch {
  /** The matching key of an epic URL: the issue number or the Jira key it ends in. */
  static trailingKey(url: string): string {
    return (
      url
        .replace(/[?#].*$/u, '')
        .split('/')
        .findLast((part) => part !== '') ?? url
    );
  }

  /** Whether an epic id from the status names this epic: for an epic Dash lists, a bare id by the last segment of the epic's URL and an `owner/repo#n` id by the repository and number in it; for one it doesn't, the id itself. */
  static names(
    epic: { key: string; url: string | null },
    epicId: string,
  ): boolean {
    if (epic.url === null) return epic.key === epicId;
    if (QualifiedIssueId.parse(epicId) !== null) {
      return QualifiedIssueId.matchesUrl(epicId, epic.url);
    }
    return epic.key === epicId;
  }

  /** Whether an epic id from the status belongs to this epic: a qualified id to the epic its URL names, a bare id to the epic that claims that number. */
  static holds(
    epic: { key: string; url: string | null; claims: boolean },
    epicId: string,
  ): boolean {
    return (
      MissionEpicMatch.names(epic, epicId) &&
      (epic.claims || QualifiedIssueId.parse(epicId) !== null)
    );
  }
}
