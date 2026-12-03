import { z } from 'zod';

import { githubClosingIssuesSchema } from '#src/contracts/github-pull-details/github-pull-details-response.ts';

/** The only document a guest token ever sends as GraphQL. REST has no endpoint for the issues a pull request closes. */
export const githubGuestClosingIssuesQuery = `
query DashGuestClosingIssues($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      closingIssuesReferences(first: 10) { totalCount nodes { number title url repository { nameWithOwner } } }
    }
  }
}`;

export const githubGuestClosingIssuesDataSchema = z.object({
  repository: z
    .object({
      pullRequest: z
        .object({ closingIssuesReferences: githubClosingIssuesSchema })
        .nullable()
        .describe(
          'Null when the repository has no pull request with that number.',
        ),
    })
    .nullable()
    .describe('Null when GitHub hides the repository from the token.'),
});
