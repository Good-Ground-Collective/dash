import type { GithubFeedPullRequest } from '#src/github-feed/contracts/github-feed.ts';
import type { ReviewSnooze } from '#src/github-feed/contracts/review-snooze.ts';

/** Review requests marked with the snooze that still holds on them. */
export class SnoozedReviewRequests {
  /** A snooze counts only while the pull request's head is the one that was snoozed, so a push ends it. */
  static of(props: {
    requests: readonly GithubFeedPullRequest[];
    snoozes: readonly ReviewSnooze[];
  }): (GithubFeedPullRequest & { snoozedUntil: string | null })[] {
    const byId = new Map(
      props.snoozes.map((snooze) => [snooze.pullRequestId, snooze]),
    );
    return props.requests.map((request) => {
      const snooze = byId.get(request.id);
      return {
        ...request,
        snoozedUntil:
          snooze?.headSha === request.headSha
            ? snooze.until.toISOString()
            : null,
      };
    });
  }

  /** The snoozes whose pull request the feed shows at another head, which a push ended for good. A snooze of a pull request the feed does not show is not one of them. */
  static moved(props: {
    requests: readonly GithubFeedPullRequest[];
    snoozes: readonly ReviewSnooze[];
  }): { pullRequestId: string; headSha: string }[] {
    const heads = new Map(
      props.requests.map((request) => [request.id, request.headSha]),
    );
    return props.snoozes
      .filter((snooze) => {
        const head = heads.get(snooze.pullRequestId);
        return head !== undefined && head !== snooze.headSha;
      })
      .map(({ pullRequestId, headSha }) => ({ pullRequestId, headSha }));
  }
}
