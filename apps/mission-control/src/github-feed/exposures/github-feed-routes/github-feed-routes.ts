import {
  type ConnectionAccess,
  WorkspaceConnectionAccess,
} from '#src/connections/services/connection-access/connection-access.ts';
import type { GithubFeedRoutesProps } from '#src/github-feed/exposures/github-feed-routes/github-feed-routes-props.ts';
import { CheckJobRoutes } from '#src/github-feed/exposures/check-job-routes/check-job-routes.ts';
import { FeedRoutes } from '#src/github-feed/exposures/feed-routes/feed-routes.ts';
import { PullDetailsRoutes } from '#src/github-feed/exposures/pull-details-routes/pull-details-routes.ts';
import { PullReviewRoutes } from '#src/github-feed/exposures/pull-review-routes/pull-review-routes.ts';
import { PullReviewSubmitRoutes } from '#src/github-feed/exposures/pull-review-routes/pull-review-submit-routes.ts';
import { ReviewBotRoutes } from '#src/github-feed/exposures/review-bot-routes/review-bot-routes.ts';
import { ReviewSnoozeRoutes } from '#src/github-feed/exposures/review-snooze-routes/review-snooze-routes.ts';
import { TicketLinkRuleRoutes } from '#src/github-feed/exposures/ticket-link-rule-routes/ticket-link-rule-routes.ts';
import { WatchedCheckRoutes } from '#src/github-feed/exposures/watched-check-routes/watched-check-routes.ts';
import { PullDetailsCache } from '#src/github-feed/services/pull-details-reader/pull-details-cache.ts';
import { ReadPullReviewState } from '#src/github-feed/services/pull-review-state/pull-review-state.ts';
import { RefreshingPullReviewSubmissions } from '#src/github-feed/services/pull-review-submissions/refreshing-pull-review-submissions.ts';
import { RecordedPullReviewSubmissions } from '#src/github-feed/services/pull-review-submissions/pull-review-submissions.ts';
import { SeededReviewBotLists } from '#src/github-feed/services/review-bot-lists/review-bot-lists.ts';
import { WorkspaceTicketLinkRuleLists } from '#src/github-feed/services/ticket-link-rule-lists/ticket-link-rule-lists.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';

type RouteSet = { register(app: ZodFastifyInstance): void };

/** Every route the GitHub feed serves, built from what the module holds. */
export class GithubFeedRoutes {
  static for(props: GithubFeedRoutesProps): RouteSet[] {
    const reviewBots = new SeededReviewBotLists({
      bots: props.reviewBots,
      connections: props.connectionWorkspaces,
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
    const access: ConnectionAccess = new WorkspaceConnectionAccess(props);
    return [
      new FeedRoutes({
        reader: props.reader,
        checks: props.watchedChecks,
        snoozes: props.reviewSnoozes,
        reviewBots,
        identity: props.identity,
        workspaces: props.workspaces,
      }),
      new ReviewBotRoutes({ lists: reviewBots, access }),
      new TicketLinkRuleRoutes({
        lists: new WorkspaceTicketLinkRuleLists({
          rules: props.ticketLinkRules,
          connections: props.connectionWorkspaces,
        }),
        access,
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
        workspaces: props.workspaces,
      }),
    ];
  }

  private static pullRoutes(props: GithubFeedRoutesProps): RouteSet[] {
    const cache = new PullDetailsCache();
    return [
      PullDetailsRoutes.fromRegistry({ ...props, cache }),
      new PullReviewRoutes({
        states: ReadPullReviewState.fromRegistry({
          registry: props.registry,
          targets: props.targets,
          linkedAccounts: props.linkedAccounts,
          guestTokens: props.guestTokens,
          ownedGithub: props.ownedGithub,
        }),
        identity: props.identity,
        workspaces: props.workspaces,
      }),
      new PullReviewSubmitRoutes({
        submissions: new RefreshingPullReviewSubmissions({
          inner: RecordedPullReviewSubmissions.fromRegistry({
            registry: props.registry,
            targets: props.targets,
            submissions: props.pullReviewSubmissions,
            linkedAccounts: props.linkedAccounts,
            ownedGithub: props.ownedGithub,
            guestTokens: props.guestTokens,
          }),
          cache,
          reconcile: {
            owned: async (connectionId) =>
              props.workflows.syncConnection({ connectionId }),
            guest: async (connectionId) =>
              props.workflows.syncGuestConnection({ connectionId }),
          },
          liveEvents: props.liveEvents,
        }),
        identity: props.identity,
        workspaces: props.workspaces,
      }),
    ];
  }
}
