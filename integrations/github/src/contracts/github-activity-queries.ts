import { githubRateLimitFields } from '#src/contracts/github-rate-limit/github-rate-limit.ts';
import { GithubRepositoryBatches } from '#src/contracts/github-repository-batches.ts';

/** GitHub Actions' App id: check suites from it are workflow runs. */
const actionsAppId = 15_368;

const repositoryFields = 'id nameWithOwner url isArchived';

/** Twice the 20 px avatar the feed draws, so it stays sharp on a dense screen. */
const githubAvatarSize = 40;

const authorFields = `author { __typename login avatarUrl(size: ${githubAvatarSize}) }`;

const failedSuiteFields = `conclusion workflowRun { id runNumber url event updatedAt workflow { name } }`;

const checkContextNodeFields = `
  __typename
  ... on CheckRun {
    name status conclusion detailsUrl completedAt databaseId summary
    checkSuite { app { slug } workflowRun { databaseId } }
  }
  ... on StatusContext { context state targetUrl description }`;

/** How many reviewers' latest reviews of one pull request a read asks for. */
export const githubLatestReviewCount = 20;

/** How many issues of one merged pull request a read asks for. */
export const githubClosingIssueCount = 10;

/** How many checks of one head commit a read asks for; GitHub allows at most 100 per page. */
export const githubCheckContextCount = 100;

const contextCounts =
  'checkRunCountsByState { state count } statusContextCountsByState { state count }';

class PullRequestFields {
  /** Authored pull requests also name their checks; the others only count them, which keeps their cost flat. */
  static selection(props: {
    withCheckContexts: boolean;
    withClosingIssues: boolean;
    withLatestReviews: boolean;
  }): string {
    return `
  ... on PullRequest {
    id number title url state isDraft mergeable mergeStateStatus reviewDecision mergedAt createdAt updatedAt headRefName headRefOid additions deletions changedFiles
    ${authorFields}
    repository { ${repositoryFields} defaultBranchRef { name } }${
      props.withClosingIssues
        ? `
    closingIssuesReferences(first: ${githubClosingIssueCount}) { nodes { number repository { nameWithOwner } } }`
        : ''
    }
    ${
      props.withLatestReviews
        ? `latestReviews(first: ${githubLatestReviewCount}) { nodes { author { __typename login } state submittedAt commit { oid } } }`
        : ''
    }
    reviewRequests(first: 10) {
      nodes {
        requestedReviewer {
          __typename
          ... on User { login }
          ... on Bot { login }
          ... on Mannequin { login }
          ... on Team { slug }
        }
      }
    }
    commits(last: 1) {
      nodes {
        commit {
          statusCheckRollup {
            state
            ${
              props.withCheckContexts
                ? `contexts(first: ${githubCheckContextCount}) { ${contextCounts} nodes { ${checkContextNodeFields} } }`
                : `contexts(first: 1) { ${contextCounts} }`
            }
          }
          checkSuites(first: 20, filterBy: { appId: ${actionsAppId} }) { nodes { ${failedSuiteFields} } }
        }
      }
    }
  }`;
  }
}

const countedPullRequestFields = PullRequestFields.selection({
  withCheckContexts: false,
  withClosingIssues: false,
  withLatestReviews: true,
});
const namedPullRequestFields = PullRequestFields.selection({
  withCheckContexts: true,
  withClosingIssues: false,
  withLatestReviews: true,
});
const mergedPullRequestFields = PullRequestFields.selection({
  withCheckContexts: false,
  withClosingIssues: true,
  withLatestReviews: false,
});

const issueFields = `
  ... on Issue {
    id number title url updatedAt
    ${authorFields}
    repository { ${repositoryFields} defaultBranchRef { name } }
    assignees(first: 10) { nodes { login } }
  }`;

const releaseFields = `id name tagName url isDraft isPrerelease createdAt publishedAt ${authorFields}`;

/**
 * How many of a repository's newest releases one read asks for. GitHub orders them only by
 * creation time or name, so a release published recently from one created before the newest
 * `githubReleaseCount` (drafts included) is missed until the repository has fewer of them.
 */
export const githubReleaseCount = 10;

const pageInfo = 'pageInfo { hasNextPage endCursor }';

const searchDocument = `
query DashActivity(
  $pageSize: Int!
  $reviewQuery: String!, $reviewAfter: String, $withReview: Boolean!
  $authoredQuery: String!, $authoredAfter: String, $withAuthored: Boolean!
  $assignedQuery: String!, $assignedAfter: String, $withAssigned: Boolean!
  $mergedQuery: String!, $mergedAfter: String, $withMerged: Boolean!
) {
  ${githubRateLimitFields}
  review: search(type: ISSUE, query: $reviewQuery, first: $pageSize, after: $reviewAfter) @include(if: $withReview) {
    ${pageInfo} nodes { ${countedPullRequestFields} }
  }
  authored: search(type: ISSUE, query: $authoredQuery, first: $pageSize, after: $authoredAfter) @include(if: $withAuthored) {
    ${pageInfo} nodes { ${namedPullRequestFields} }
  }
  assigned: search(type: ISSUE, query: $assignedQuery, first: $pageSize, after: $assignedAfter) @include(if: $withAssigned) {
    ${pageInfo} nodes { ${issueFields} }
  }
  merged: search(type: ISSUE, query: $mergedQuery, first: $pageSize, after: $mergedAfter) @include(if: $withMerged) {
    ${pageInfo} nodes { ${mergedPullRequestFields} }
  }
}`;

/**
 * The GraphQL documents the activity feed sends. Repositories are batched as aliases
 * `repository0`, `repository1`… whose owner and name travel as variables, never in the text.
 */
export const githubActivityQueries = {
  search: searchDocument,

  defaultBranches(count: number): string {
    return `query DashDefaultBranches(${GithubRepositoryBatches.declarations(count)}) {
  ${githubRateLimitFields}${GithubRepositoryBatches.aliases({
    count,
    fields: `
    ${repositoryFields}
    defaultBranchRef {
      name
      target {
        ... on Commit {
          oid
          statusCheckRollup {
            state
            contexts(first: ${githubCheckContextCount}) { totalCount nodes { ${checkContextNodeFields} } }
          }
          checkSuites(first: 20, filterBy: { appId: ${actionsAppId} }) { nodes { ${failedSuiteFields} } }
        }
      }
    }`,
  })}\n}`;
  },

  /**
   * Read apart from the default branches: an installation without Contents access may be
   * refused a repository's releases, and that must cost only the releases, not the runs.
   */
  releases(count: number): string {
    return `query DashReleases(${GithubRepositoryBatches.declarations(count)}) {
  ${githubRateLimitFields}${GithubRepositoryBatches.aliases({
    count,
    fields: `
    id
    releases(first: ${githubReleaseCount}, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { ${releaseFields} } }`,
  })}\n}`;
  },
};
