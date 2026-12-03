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
}
