import type { GithubFeedRoutesProps } from '#src/github-feed/exposures/github-feed-routes/github-feed-routes-props.ts';
import { CheckJobRoutes } from '#src/github-feed/exposures/check-job-routes/check-job-routes.ts';
import { FeedRoutes } from '#src/github-feed/exposures/feed-routes/feed-routes.ts';
import { PullDetailsRoutes } from '#src/github-feed/exposures/pull-details-routes/pull-details-routes.ts';
import { PullReviewRoutes } from '#src/github-feed/exposures/pull-review-routes/pull-review-routes.ts';
import { ReviewBotRoutes } from '#src/github-feed/exposures/review-bot-routes/review-bot-routes.ts';
import { ReviewSnoozeRoutes } from '#src/github-feed/exposures/review-snooze-routes/review-snooze-routes.ts';
import { TicketLinkRuleRoutes } from '#src/github-feed/exposures/ticket-link-rule-routes/ticket-link-rule-routes.ts';
import { WatchedCheckRoutes } from '#src/github-feed/exposures/watched-check-routes/watched-check-routes.ts';
import { ReadPullReviewState } from '#src/github-feed/services/pull-review-state/pull-review-state.ts';
import { SeededReviewBotLists } from '#src/github-feed/services/review-bot-lists/review-bot-lists.ts';
import { OwnedTicketLinkRuleLists } from '#src/github-feed/services/ticket-link-rule-lists/ticket-link-rule-lists.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

type RouteSet = { register(app: ZodFastifyInstance): void };

/** Every route the GitHub feed serves, built from what the module holds. */
export class GithubFeedRoutes {
  static for(props: GithubFeedRoutesProps): RouteSet[] {
    const reviewBots = new SeededReviewBotLists({
      bots: props.reviewBots,
      owners: props.connectionOwnership,
      seedLogin: props.reviewBotLogin,
    });
    return [
      ...GithubFeedRoutes.feedRoutes(props, reviewBots),
      ...GithubFeedRoutes.pullRoutes(props),
    ];
  }

  private static feedRoutes(
    props: GithubFeedRoutesProps,
    reviewBots: SeededReviewBotLists,
  ): RouteSet[] {
    return [
      new FeedRoutes({
        reader: props.reader,
        checks: props.watchedChecks,
        snoozes: props.reviewSnoozes,
        reviewBots,
        identity: props.identity,
      }),
      new ReviewBotRoutes({ lists: reviewBots, identity: props.identity }),
      new TicketLinkRuleRoutes({
        lists: new OwnedTicketLinkRuleLists({
          rules: props.ticketLinkRules,
          owners: props.connectionOwnership,
        }),
        identity: props.identity,
      }),
      new WatchedCheckRoutes({
        checks: props.watchedChecks,
        identity: props.identity,
      }),
      ReviewSnoozeRoutes.publishing({
        snoozes: props.reviewSnoozes,
        liveEvents: props.liveEvents,
        identity: props.identity,
      }),
      CheckJobRoutes.fromRegistry({
        registry: props.registry,
        checkJobs: props.checkJobs,
        identity: props.identity,
      }),
    ];
  }

  private static pullRoutes(props: GithubFeedRoutesProps): RouteSet[] {
    return [
      PullDetailsRoutes.fromRegistry(props),
      new PullReviewRoutes({
        states: ReadPullReviewState.fromRegistry({
          registry: props.registry,
          targets: props.targets,
          linkedAccounts: props.linkedAccounts,
          guestTokens: props.guestTokens,
          ownedGithub: props.ownedGithub,
        }),
        identity: props.identity,
      }),
    ];
  }
}
