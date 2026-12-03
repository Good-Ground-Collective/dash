import {
  activityFeedCapability,
  type CheckJobLogs,
  checkJobLogsCapability,
  guestActivityFeedCapability,
  guestPullRequestDetailsCapability,
  type IntegrationRegistry,
  pullRequestDetailsCapability,
} from '@dash/integrations-core';
import { DBOS } from '@dbos-inc/dbos-sdk';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import type { LinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { WebhookEventRegistry } from '#src/connections/services/webhook-event-registry/webhook-event-registry.ts';
import type { GithubSource } from '#src/github-feed/contracts/github-source.ts';
import { githubFeedEvents } from '#src/github-feed/definitions/feed-events/feed-events.ts';
import { CheckJobRoutes } from '#src/github-feed/exposures/check-job-routes/check-job-routes.ts';
import { FeedRoutes } from '#src/github-feed/exposures/feed-routes/feed-routes.ts';
import { PullDetailsRoutes } from '#src/github-feed/exposures/pull-details-routes/pull-details-routes.ts';
import { ReviewSnoozeRoutes } from '#src/github-feed/exposures/review-snooze-routes/review-snooze-routes.ts';
import { WatchedCheckRoutes } from '#src/github-feed/exposures/watched-check-routes/watched-check-routes.ts';
import {
  type CheckJobRepository,
  DrizzleCheckJobRepository,
} from '#src/github-feed/repositories/check-jobs/check-job-repository.ts';
import type { GithubRecordReader } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import {
  DrizzleGithubRecordWriter,
  type GithubRecordWriter,
} from '#src/github-feed/repositories/github-records/github-record-writer.ts';
import {
  DrizzlePullDetailsRepository,
  type PullDetailsRepository,
} from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import {
  DrizzleReviewSnoozeRepository,
  type ReviewSnoozeRepository,
} from '#src/github-feed/repositories/review-snoozes/review-snooze-repository.ts';
import {
  DrizzleSyncRequestRepository,
  type SyncRequestRepository,
} from '#src/github-feed/repositories/sync-requests/sync-request-repository.ts';
import {
  DrizzleWatchedChecksRepository,
  type WatchedChecksRepository,
} from '#src/github-feed/repositories/watched-checks/watched-checks-repository.ts';
import { InstalledCheckJobReader } from '#src/github-feed/services/check-job-reader/check-job-reader.ts';
import { LiveGithubFeedAnnouncement } from '#src/github-feed/services/github-feed-announcement/github-feed-announcement.ts';
import { GithubFeedEventHandler } from '#src/github-feed/services/github-feed-event-handler/github-feed-event-handler.ts';
import { GithubGuestReconcileWorkflows } from '#src/github-feed/services/github-guest-reconcile-workflows/github-guest-reconcile-workflows.ts';
import { GithubReconcileWorkflows } from '#src/github-feed/services/github-reconcile-workflows/github-reconcile-workflows.ts';
import {
  type GithubReconcile,
  SourcedGithubReconcile,
} from '#src/github-feed/services/github-reconcile/github-reconcile.ts';
import { RecordedGithubSyncRequests } from '#src/github-feed/services/github-sync-requests/github-sync-requests.ts';
import { GuestGithubSource } from '#src/github-feed/services/guest-github-source/guest-github-source.ts';
import type { MajorBreakAttention } from '#src/github-feed/services/major-break-attention/major-break-attention.ts';
import {
  type MajorBreakWatch,
  RuleMajorBreakWatch,
} from '#src/github-feed/services/major-break-watch/major-break-watch.ts';
import { OwnedGithubSource } from '#src/github-feed/services/owned-github-source/owned-github-source.ts';
import { CachedPullDetailsReader } from '#src/github-feed/services/pull-details-reader/pull-details-reader.ts';
import { PublishingReviewSnoozes } from '#src/github-feed/services/review-snoozes/review-snoozes.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const githubFeedModulePropsSchema = z.object({
  registry: z.custom<IntegrationRegistry>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  linkedAccounts: z.custom<Pick<LinkedAccountRepository, 'find'>>(),
  reader: z.custom<GithubRecordReader>(),
  checkJobs: z.custom<CheckJobRepository>(),
  targets: z.custom<PullDetailsRepository>(),
  writer: z.custom<GithubRecordWriter>(),
  connections: z.custom<Pick<ConnectionRepository, 'connectionIdsFor'>>(),
  syncRequests: z.custom<SyncRequestRepository>(),
  watchedChecks: z.custom<WatchedChecksRepository>(),
  reviewSnoozes: z.custom<ReviewSnoozeRepository>(),
  webhookEvents: z.custom<WebhookEventRegistry>(),
  liveEvents: z.custom<LiveEvents>(),
  majorBreakAttention: z
    .custom<MajorBreakAttention>()
    .describe(
      'Where a watched workflow failing on its default branch is raised for the person who watches it.',
    ),
  reviewBotLogin: z
    .string()
    .min(1)
    .describe(
      'The review bot’s normalized login, whose latest review on each pull request’s head the feed reports.',
    ),
  guestTokens: z
    .custom<Pick<GithubGuestVault, 'open'>>()
    .nullable()
    .default(null)
    .describe(
      'Opens the tokens of guest connections to read them. Null leaves guest connections unread.',
    ),
});

/**
 * The GitHub feed: tables every kind of connection writes into, a reconcile that keeps
 * them fresh, `GET /integrations/github/feed`, the routes that choose which checks the feed watches, and
 * `GET /integrations/github/check-jobs/:jobId`, which reads a failing check's log from GitHub when asked, and `GET /integrations/github/pulls/:id`, which reads a pull request's conversation, reviewers and closing issues the same way, through an owned or a guest connection. Owned connections are read through the
 * GitHub integration's activity feed, and without the App configured there is nothing to read
 * there. Guest connections are read through its guest activity feed with the token their owner gave.
 * Webhook events the feed shows read their connection again within seconds. Each read also
 * raises a major break for every workflow the person watches that failed on its repository's
 * default branch, and clears it once the workflow passes there.
 */
export class GithubFeedModule
  implements HttpModule, WorkflowModule, ConnectListener
{
  readonly plugin: FastifyPluginAsyncZod;
  readonly reconcile: GithubReconcile;
  private readonly workflows: GithubReconcileWorkflows;
  private readonly guestWorkflows: GithubGuestReconcileWorkflows;
  private readonly syncRequests: RecordedGithubSyncRequests;

  constructor(input: z.input<typeof githubFeedModulePropsSchema>) {
    const props = githubFeedModulePropsSchema.parse(input);
    this.reconcile = new SourcedGithubReconcile({
      sources: GithubFeedModule.sources(props),
      reader: props.reader,
      writer: props.writer,
      majorBreaks: GithubFeedModule.majorBreaks(props),
    });
    const syncRequests = new RecordedGithubSyncRequests({
      connections: props.connections,
      requests: props.syncRequests,
    });
    this.syncRequests = syncRequests;
    this.workflows = new GithubReconcileWorkflows({
      reconcile: this.reconcile,
      syncRequests,
      announcement: new LiveGithubFeedAnnouncement({
        liveEvents: props.liveEvents,
      }),
    });
    this.guestWorkflows = new GithubGuestReconcileWorkflows({
      reconcile: this.reconcile,
      reads: this.workflows,
    });
    for (const { event, actions } of githubFeedEvents) {
      props.webhookEvents.register(
        new GithubFeedEventHandler({
          event,
          actions,
          syncRequests,
          workflows: this.workflows,
        }),
      );
    }
    const routes = new FeedRoutes({
      reader: props.reader,
      checks: props.watchedChecks,
      snoozes: props.reviewSnoozes,
      identity: props.identity,
    });
    const watchedCheckRoutes = new WatchedCheckRoutes({
      checks: props.watchedChecks,
      identity: props.identity,
    });
    const reviewSnoozeRoutes = GithubFeedModule.snoozeRoutes(props);
    const checkJobRoutes = new CheckJobRoutes({
      jobs: new InstalledCheckJobReader({
        jobs: props.checkJobs,
        logs: GithubFeedModule.checkJobLogs(props.registry),
      }),
      identity: props.identity,
    });
    const pullDetailsRoutes = GithubFeedModule.pullDetailsRoutes(props);
    this.plugin = async (app) => {
      routes.register(app);
      watchedCheckRoutes.register(app);
      reviewSnoozeRoutes.register(app);
      checkJobRoutes.register(app);
      pullDetailsRoutes.register(app);
    };
  }

  async connected(props: { provider: string; userId: string }): Promise<void> {
    if (props.provider === 'github') {
      await this.workflows.syncPerson({ userId: props.userId });
    }
  }

  /** Runs inside the workflow that reinstated the connection, like a webhook handler. */
  async reinstated(props: {
    provider: string;
    installationId: string;
  }): Promise<void> {
    if (props.provider !== 'github') {
      return;
    }
    const connectionId = await DBOS.runStep(
      () =>
        this.syncRequests.request({
          installationId: props.installationId,
          requestedAt: new Date(),
        }),
      { name: 'githubRequestReinstatedSync' },
    );
    if (connectionId !== null) {
      await this.workflows.syncConnection({ connectionId });
    }
  }

  async activate(): Promise<void> {
    await this.workflows.activate();
    await this.guestWorkflows.activate();
  }

  registerWorkflows(): void {
    this.workflows.registerWorkflows();
    this.guestWorkflows.registerWorkflows();
  }

  /** The repositories the module keeps in `database` that nothing else reads: the check jobs, the pull requests, the record writer, the sync requests, the watched checks and the review snoozes. */
  static storedIn(props: { database: Database }) {
    return {
      checkJobs: new DrizzleCheckJobRepository(props),
      targets: new DrizzlePullDetailsRepository(props),
      writer: new DrizzleGithubRecordWriter(props),
      syncRequests: new DrizzleSyncRequestRepository(props),
      watchedChecks: new DrizzleWatchedChecksRepository(props),
      reviewSnoozes: new DrizzleReviewSnoozeRepository(props),
    };
  }

  private static snoozeRoutes(
    props: z.output<typeof githubFeedModulePropsSchema>,
  ): ReviewSnoozeRoutes {
    return new ReviewSnoozeRoutes({
      snoozes: new PublishingReviewSnoozes({
        snoozes: props.reviewSnoozes,
        liveEvents: props.liveEvents,
      }),
      identity: props.identity,
    });
  }

  private static majorBreaks(
    props: z.output<typeof githubFeedModulePropsSchema>,
  ): MajorBreakWatch {
    return new RuleMajorBreakWatch({
      checks: props.watchedChecks,
      attention: props.majorBreakAttention,
    });
  }

  private static sources(
    props: z.output<typeof githubFeedModulePropsSchema>,
  ): GithubSource[] {
    return [
      ...GithubFeedModule.ownedSources(props),
      ...GithubFeedModule.guestSources(props),
    ];
  }

  private static ownedSources(
    props: z.output<typeof githubFeedModulePropsSchema>,
  ): GithubSource[] {
    return props.registry
      .offering(activityFeedCapability)
      .filter(({ integration }) => integration.provider === 'github')
      .map(
        ({ implementation }) =>
          new OwnedGithubSource({
            feed: implementation,
            linkedAccounts: props.linkedAccounts,
            watchedChecks: props.watchedChecks,
            reviewBotLogin: props.reviewBotLogin,
          }),
      );
  }

  private static guestSources(
    props: z.output<typeof githubFeedModulePropsSchema>,
  ): GithubSource[] {
    const { guestTokens } = props;
    if (guestTokens === null) {
      return [];
    }
    return props.registry
      .offering(guestActivityFeedCapability)
      .filter(({ integration }) => integration.provider === 'github')
      .map(
        ({ implementation }) =>
          new GuestGithubSource({
            feed: implementation,
            tokens: guestTokens,
            reviewBotLogin: props.reviewBotLogin,
          }),
      );
  }

  private static pullDetailsRoutes(
    props: z.output<typeof githubFeedModulePropsSchema>,
  ): PullDetailsRoutes {
    const github = ({ integration }: { integration: { provider: string } }) =>
      integration.provider === 'github';
    return new PullDetailsRoutes({
      reader: new CachedPullDetailsReader({
        targets: props.targets,
        owned:
          props.registry.offering(pullRequestDetailsCapability).find(github)
            ?.implementation ?? null,
        guest:
          props.registry
            .offering(guestPullRequestDetailsCapability)
            .find(github)?.implementation ?? null,
        guestTokens: props.guestTokens,
      }),
      identity: props.identity,
    });
  }

  private static checkJobLogs(
    registry: IntegrationRegistry,
  ): CheckJobLogs | null {
    return (
      registry
        .offering(checkJobLogsCapability)
        .find(({ integration }) => integration.provider === 'github')
        ?.implementation ?? null
    );
  }
}
