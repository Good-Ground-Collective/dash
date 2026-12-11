import { MissionWording } from '#lib/objectives/mission/mission-wording.ts';
import { QualifiedIssueId } from '#lib/objectives/mission/qualified-issue-id.ts';

/** How an Epic order row names its epic. */
export class MissionEpicReference {
  /** How an epic row names its epic: a GitHub epic outside the mission's repository as `repo#n`, otherwise `#n` or the Jira key. */
  static of(
    epic: { key: string; url: string | null },
    repository: string | null,
  ): string {
    const issue = epic.url === null ? null : QualifiedIssueId.fromUrl(epic.url);
    if (issue === null || repository === null) {
      return MissionWording.reference(epic.key, repository);
    }
    return MissionWording.reference(
      `${issue.owner}/${issue.repository}#${issue.number}`,
      repository,
    );
  }
}
