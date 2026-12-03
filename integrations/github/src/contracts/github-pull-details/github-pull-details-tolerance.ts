import { GithubNestedTolerance } from '#src/services/github-graphql/github-nested-tolerance.ts';

/**
 * A FORBIDDEN on one closing issue, such as an issue in a repository the token cannot read,
 * makes GitHub null that node. The pull request is still readable, so the read goes on
 * without it. A FORBIDDEN anywhere else, including the pull request itself, its other
 * connections, or with no path, means the read is not permitted and stays fatal.
 */
export const nestedClosingIssueForbidden = new GithubNestedTolerance({
  types: new Set(['FORBIDDEN']),
  pathPrefix: ['repository', 'pullRequest', 'closingIssuesReferences'],
});
