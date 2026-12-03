/** Errors of these types are tolerated when they happened deeper than `deeperThan` path segments below the root field, and fatal anywhere else, including when GitHub gives no path. */
export interface GithubNestedTolerance {
  types: ReadonlySet<string>;
  deeperThan: number;
}

/**
 * A FORBIDDEN under `repository.pullRequest`, such as a closing issue in a repository the
 * token cannot read, makes GitHub null that one node. The pull request is still readable, so
 * the read goes on without the node. A FORBIDDEN at `repository` or `pullRequest` itself, or
 * with no path, means the pull request is unreadable and stays fatal.
 */
export const nestedPullRequestForbidden: GithubNestedTolerance = {
  types: new Set(['FORBIDDEN']),
  deeperThan: 2,
};
