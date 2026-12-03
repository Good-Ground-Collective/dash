import type {
  PullRequestDetails,
  PullRequestPerson,
  PullRequestReviewState,
} from '@dash/integrations-core';

import type { GithubPullDetailsNode } from '#src/contracts/github-pull-details/github-pull-details-response.ts';

const ghost = 'ghost';

interface Counted<Node> {
  totalCount: number;
  nodes: readonly (Node | null)[] | null;
}

/** Maps GitHub's pull request node to the provider-neutral details. */
export class GithubPullDetailsRecords {
  static details(node: GithubPullDetailsNode): PullRequestDetails {
    return {
      comments: GithubPullDetailsRecords.nodesOf(node.comments).map(
        (comment) => ({
          author: GithubPullDetailsRecords.person(comment.author),
          body: comment.body,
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
      closingIssues: GithubPullDetailsRecords.nodesOf(
        node.closingIssuesReferences,
      ).map((issue) => ({
        repository: issue.repository.nameWithOwner,
        number: issue.number,
        title: issue.title,
        url: issue.url,
      })),
      truncated: [
        node.comments,
        node.reviews,
        node.latestOpinionatedReviews,
        node.reviewRequests,
        node.closingIssuesReferences,
      ].some((connection) => GithubPullDetailsRecords.isTruncated(connection)),
    };
  }

  private static nodesOf<Node>(connection: Counted<Node> | null): Node[] {
    return (connection?.nodes ?? []).filter((node) => node !== null);
  }

  /** More exist than came back, counted before pending reviews are dropped. */
  private static isTruncated(connection: Counted<unknown> | null): boolean {
    return (
      connection !== null &&
      connection.totalCount > (connection.nodes?.length ?? 0)
    );
  }

  private static person(
    actor: { login: string; avatarUrl?: string | null | undefined } | null,
  ): PullRequestPerson {
    return actor === null
      ? { login: ghost, avatarUrl: null }
      : { login: actor.login, avatarUrl: actor.avatarUrl ?? null };
  }
}
