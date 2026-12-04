import { githubRateLimitFields } from '#src/contracts/github-rate-limit/github-rate-limit.ts';

/** The most issue comments and reviews one read asks for, the latest of each. */
export const githubPullDetailsConversationLimit = 50;

const author = 'author { login avatarUrl(size: 40) }';

/** Reads one pull request by repository and number, not by node id, which guest-stored ids may not match. */
export const githubPullDetailsQuery = `
query DashPullDetails($owner: String!, $name: String!, $number: Int!) {
  ${githubRateLimitFields}
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      body bodyHTML
      comments(last: ${String(githubPullDetailsConversationLimit)}) { totalCount nodes { url createdAt body bodyHTML ${author} } }
      reviews(last: ${String(githubPullDetailsConversationLimit)}) { totalCount nodes { url state body bodyHTML submittedAt commit { oid } ${author} } }
      latestOpinionatedReviews(first: 20) { totalCount nodes { state submittedAt author { login } } }
      reviewRequests(first: 20) { totalCount nodes { requestedReviewer { __typename ... on User { login } ... on Bot { login } ... on Mannequin { login } ... on Team { slug } } } }
      closingIssuesReferences(first: 10) { totalCount nodes { number title url repository { nameWithOwner } } }
    }
  }
}`;
