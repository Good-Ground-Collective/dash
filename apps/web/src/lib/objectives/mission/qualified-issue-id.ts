const qualifiedPattern = /^([^/\s#]+)\/([^/\s#]+)#(\d+)$/u;
const urlPattern = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/issues\/(\d+)$/u;

/** An issue id flight-rules qualified with its repository. */
export interface QualifiedIssue {
  owner: string;
  repository: string;
  number: string;
}

/**
 * flight-rules writes a bare number for an issue in the repository it is configured for and
 * `owner/repo#n` for an issue anywhere else, with the case of owner and repository as the
 * tracker reports them, which may differ from the case in the issue's URL.
 */
export class QualifiedIssueId {
  /** The parts of an `owner/repo#n` id, or null for a bare number, a Jira key or anything else. */
  static parse(id: string): QualifiedIssue | null {
    const parts = qualifiedPattern.exec(id);
    if (parts === null) return null;
    const [, owner = '', repository = '', number = ''] = parts;
    return { owner, repository, number };
  }

  /** The repository and number of a GitHub issue URL, or null for any other URL. */
  static fromUrl(url: string): QualifiedIssue | null {
    const parts = urlPattern.exec(
      url.replace(/[?#].*$/u, '').replace(/\/+$/u, ''),
    );
    if (parts === null) return null;
    const [, owner = '', repository = '', number = ''] = parts;
    return { owner, repository, number };
  }

  /** Whether a qualified id names the issue at `url`, ignoring letter case; false for an id that is not qualified. */
  static matchesUrl(id: string, url: string): boolean {
    const issue = QualifiedIssueId.parse(id);
    if (issue === null) return false;
    const path = url
      .replace(/[?#].*$/u, '')
      .replace(/\/+$/u, '')
      .toLowerCase();
    return path.endsWith(
      `/${issue.owner}/${issue.repository}/issues/${issue.number}`.toLowerCase(),
    );
  }

  /** Whether a qualified id names an issue of `repository`, given as `owner/name`, ignoring letter case. */
  static isIn(id: string, repository: string | null): boolean {
    const issue = QualifiedIssueId.parse(id);
    return (
      issue !== null &&
      repository !== null &&
      `${issue.owner}/${issue.repository}`.toLowerCase() ===
        repository.toLowerCase()
    );
  }
}
