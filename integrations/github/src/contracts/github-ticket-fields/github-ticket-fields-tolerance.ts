import { GithubNestedTolerance } from '#src/services/github-graphql/github-nested-tolerance.ts';

/**
 * GitHub answers NOT_FOUND, beside the rest of the data, for a Project with no field of the
 * mapped priority name, and its tickets keep their label priority. A NOT_FOUND anywhere else,
 * the Project itself included, stays fatal.
 */
export const missingMappedPriorityField = new GithubNestedTolerance({
  types: new Set(['NOT_FOUND']),
  pathPrefix: ['node', 'mappedPriority'],
  includesPrefix: true,
});
