import type {
  PullRequestClosingIssue,
  PullRequestDetails,
  PullRequestPerson,
  PullRequestReviewState,
} from '@dash/integrations-core';

import type {
  GithubClosingIssues,
  GithubPullDetailsNode,
} from '#src/contracts/github-pull-details/github-pull-details-response.ts';

const ghost = 'ghost';

interface Counted<Node> {
  totalCount: number;
  nodes: readonly (Node | null)[] | null;
}

/** Maps GitHub's pull request node to the provider-neutral details. */
export class GithubPullDetailsRecords {
  static details(node: GithubPullDetailsNode): PullRequestDetails {
    return {
      description: { body: node.body, bodyHtml: node.bodyHTML },
      comments: GithubPullDetailsRecords.nodesOf(node.comments).map(
        (comment) => ({
          author: GithubPullDetailsRecords.person(comment.author),
          body: comment.body,
          bodyHtml: comment.bodyHTML,
          createdAt: comment.createdAt,
          url: comment.url,
        }),
      ),
      reviews: GithubPullDetailsRecords.nodesOf(node.reviews).flatMap(
        (review) =>
          review.state === 'PENDING'
            ? []
            : [
                {
                  author: GithubPullDetailsRecords.person(review.author),
                  state: review.state,
                  body: review.body,
                  bodyHtml: review.bodyHTML,
                  submittedAt: review.submittedAt,
                  commitSha: review.commit?.oid ?? null,
                  url: review.url,
                },
              ],
      ),
      reviewers: GithubPullDetailsRecords.nodesOf(
        node.latestOpinionatedReviews,
      ).map((review) => ({
        login: review.author?.login ?? ghost,
        state: review.state satisfies PullRequestReviewState,
        submittedAt: review.submittedAt,
      })),
      requestedReviewers: GithubPullDetailsRecords.nodesOf(
        node.reviewRequests,
      ).flatMap(({ requestedReviewer }) =>
        requestedReviewer === null ? [] : [requestedReviewer],
      ),
      closingIssues: GithubPullDetailsRecords.closingIssues(
        node.closingIssuesReferences,
      ),
      truncated:
        [
          node.comments,
          node.reviews,
          node.latestOpinionatedReviews,
          node.reviewRequests,
        ].some((connection) =>
          GithubPullDetailsRecords.isTruncated(connection),
        ) ||
        GithubPullDetailsRecords.closingIssuesTruncated(
          node.closingIssuesReferences,
        ),
    };
  }

  /** The closing issues that came back; a node GitHub nulled, such as an issue in a repository the token cannot read, is dropped. */
  static closingIssues(
    connection: GithubClosingIssues,
  ): PullRequestClosingIssue[] {
    return GithubPullDetailsRecords.nodesOf(connection).map((issue) => ({
      repository: issue.repository.nameWithOwner,
      number: issue.number,
      title: issue.title,
      url: issue.url,
    }));
  }

  /** More closing issues exist than came back, so a node GitHub nulled counts as missing. */
  static closingIssuesTruncated(connection: GithubClosingIssues): boolean {
    return (
      connection !== null &&
      connection.totalCount >
        GithubPullDetailsRecords.nodesOf(connection).length
    );
  }

  /** More exist than came back, counted before pending reviews are dropped. */
  static isTruncated(connection: Counted<unknown> | null): boolean {
    return (
      connection !== null &&
      connection.totalCount > (connection.nodes?.length ?? 0)
    );
  }

  private static nodesOf<Node>(connection: Counted<Node> | null): Node[] {
    return (connection?.nodes ?? []).filter((node) => node !== null);
  }

  private static person(
    actor: { login: string; avatarUrl?: string | null | undefined } | null,
  ): PullRequestPerson {
    return actor === null
      ? { login: ghost, avatarUrl: null }
      : { login: actor.login, avatarUrl: actor.avatarUrl ?? null };
  }
}
