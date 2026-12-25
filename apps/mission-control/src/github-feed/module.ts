import {
  activityFeedCapability,
  guestActivityFeedCapability,
  type IntegrationRegistry,
} from '@dash/integrations-core';
import { DBOS } from '@dbos-inc/dbos-sdk';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import type { ConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import type { LinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import type { GithubGuestVault } from '#src/connections/services/github-guest-vault/github-guest-vault.ts';
import type { WebhookEventRegistry } from '#src/connections/services/webhook-event-registry/webhook-event-registry.ts';
import type { GithubSource } from '#src/github-feed/contracts/github-source.ts';
import { GithubFeedRoutes } from '#src/github-feed/exposures/github-feed-routes/github-feed-routes.ts';
import {
  type CheckJobRepository,
  DrizzleCheckJobRepository,
} from '#src/github-feed/repositories/check-jobs/check-job-repository.ts';
import {
  DrizzleGithubConnectionWorkspaces,
  type GithubConnectionWorkspaces,
} from '#src/github-feed/repositories/connection-workspaces/github-connection-workspaces.ts';
import type { GithubRecordReader } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import {
  DrizzleMajorBreakDecisionRepository,
  type MajorBreakDecisionRepository,
} from '#src/github-feed/repositories/major-break-decisions/major-break-decision-repository.ts';
import {
  DrizzleGithubRecordWriter,
  type GithubRecordWriter,
} from '#src/github-feed/repositories/github-records/github-record-writer.ts';
import {
  DrizzlePullDetailsRepository,
  type PullDetailsRepository,
  type ReviewTargetRepository,
} from '#src/github-feed/repositories/pull-details/pull-details-repository.ts';
import {
  DrizzlePullReviewSubmissionRepository,
  type PullReviewSubmissionRepository,
} from '#src/github-feed/repositories/pull-review-submissions/pull-review-submission-repository.ts';
import {
  DrizzleReviewSnoozeRepository,
  type ReviewSnoozeRepository,
} from '#src/github-feed/repositories/review-snoozes/review-snooze-repository.ts';
import {
  DrizzleReviewBotRepository,
  type ReviewBotRepository,
} from '#src/github-feed/repositories/review-bots/review-bot-repository.ts';
import {
  DrizzleTicketLinkRuleRepository,
  type TicketLinkRuleRepository,
} from '#src/github-feed/repositories/ticket-link-rules/ticket-link-rule-repository.ts';
import {
  DrizzleSyncRequestRepository,
  type SyncRequestRepository,
} from '#src/github-feed/repositories/sync-requests/sync-request-repository.ts';
import {
  DrizzleWatchedChecksRepository,
  type WatchedChecksRepository,
} from '#src/github-feed/repositories/watched-checks/watched-checks-repository.ts';
import { LiveGithubFeedAnnouncement } from '#src/github-feed/services/github-feed-announcement/github-feed-announcement.ts';
import { GithubFeedWebhookHandlers } from '#src/github-feed/services/github-feed-webhook-handlers/github-feed-webhook-handlers.ts';
import { GithubGuestReconcileWorkflows } from '#src/github-feed/services/github-guest-reconcile-workflows/github-guest-reconcile-workflows.ts';
import { GithubReconcileWorkflows } from '#src/github-feed/services/github-reconcile-workflows/github-reconcile-workflows.ts';
import {
  type GithubReconcile,
  SourcedGithubReconcile,
} from '#src/github-feed/services/github-reconcile/github-reconcile.ts';
import { ConnectableReviewRequestWatch } from '#src/github-feed/services/review-request-watch/connectable-review-request-watch.ts';
import type {
  ReviewRequestFeed,
  ReviewRequestWatch,
} from '#src/github-feed/services/review-request-watch/review-request-watch.ts';
import { RecordedGithubSyncRequests } from '#src/github-feed/services/github-sync-requests/github-sync-requests.ts';
import { GuestGithubSource } from '#src/github-feed/services/guest-github-source/guest-github-source.ts';
import type { MajorBreakAttention } from '#src/github-feed/services/major-break-attention/major-break-attention.ts';
import { RuleMajorBreakWatch } from '#src/github-feed/services/major-break-watch/major-break-watch.ts';
import { OwnedGithubSource } from '#src/github-feed/services/owned-github-source/owned-github-source.ts';
import {
  type PullDiffReader,
  RegistryPullDiffReader,
} from '#src/github-feed/services/pull-diff-reader/pull-diff-reader.ts';
import { ReadPullReviewState } from '#src/github-feed/services/pull-review-state/pull-review-state.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { WorkspaceAuthorization } from '#src/workspaces/services/workspace-authorization/workspace-authorization.ts';

const githubFeedModulePropsSchema = z.object({
  registry: z.custom<IntegrationRegistry>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<WorkspaceRepository>(),
  authorization: z.custom<WorkspaceAuthorization>(),
  linkedAccounts: z.custom<Pick<LinkedAccountRepository, 'find'>>(),
  reader: z.custom<GithubRecordReader>(),
  checkJobs: z.custom<CheckJobRepository>(),
  targets: z.custom<PullDetailsRepository & ReviewTargetRepository>(),
  writer: z.custom<GithubRecordWriter>(),
  connections:
    z.custom<Pick<ConnectionRepository, 'connectionsForInstallations'>>(),
  syncRequests: z.custom<SyncRequestRepository>(),
  watchedChecks: z.custom<WatchedChecksRepository>(),
  majorBreakDecisions: z.custom<MajorBreakDecisionRepository>(),
  reviewSnoozes: z.custom<ReviewSnoozeRepository>(),
  pullReviewSubmissions: z.custom<PullReviewSubmissionRepository>(),
  connectionWorkspaces: z.custom<GithubConnectionWorkspaces>(),
  reviewBots: z.custom<ReviewBotRepository>(),
  ticketLinkRules: z.custom<TicketLinkRuleRepository>(),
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
      'The normalised login of the review bot a connection with no list of its own reviews by.',
    ),
  ownedGithub: z
    .custom<
      () => Pick<OwnedConnections, 'userGrant' | 'writeAsPerson'> | undefined
    >()
    .default(() => () => undefined)
    .describe(
      'The GitHub owned connections, once the connections module exists. Undefined until then.',
    ),
  guestTokens: z
    .custom<
      Pick<GithubGuestVault, 'open' | 'reviewAccess' | 'recordReviewAccess'>
    >()
    .nullable()
    .default(null)
    .describe(
      'Opens the tokens of guest connections to read them. Null leaves guest connections unread.',
    ),
});

/**
 * The GitHub feed: tables every kind of connection writes into, a reconcile that keeps
 * them fresh, `GET /integrations/github/feed`, the routes that choose which checks the feed watches, and
 * `GET /integrations/github/check-jobs/:jobId`, which reads a failing check's log from GitHub when asked, and `GET /integrations/github/pulls/:id`, which reads a pull request's conversation, reviewers and closing issues the same way, through an owned or a guest connection, and `GET /integrations/github/pulls/:id/review-state`, which answers whether the person can review it and as which login, and `POST /integrations/github/pulls/:id/reviews`, which posts their review. Owned connections are read through the
 * GitHub integration's activity feed, and without the App configured there is nothing to read
 * there. Guest connections are read through its guest activity feed with the token their owner gave.
 * Webhook events the feed shows read their connection again within seconds. Each read also
 * raises a major break for every workflow the person watches that failed on its repository's
 * default branch, and clears it once the workflow passes there.
 */
export class GithubFeedModule
  implements HttpModule, WorkflowModule, ConnectListener, ReviewRequestFeed
{
  readonly plugin: FastifyPluginAsyncZod;
  readonly reconcile: GithubReconcile;
  /** Reads a pull request's diff through the connection that reaches it, for another module to be given. */
  readonly pullDiffs: PullDiffReader;
  private readonly workflows: GithubReconcileWorkflows;
  private readonly guestWorkflows: GithubGuestReconcileWorkflows;
  private readonly syncRequests: RecordedGithubSyncRequests;
  private readonly reviewRequests = new ConnectableReviewRequestWatch();

  constructor(input: z.input<typeof githubFeedModulePropsSchema>) {
    const props = githubFeedModulePropsSchema.parse(input);
    this.pullDiffs = RegistryPullDiffReader.fromRegistry({
      registry: props.registry,
      targets: props.targets,
      guestTokens: props.guestTokens,
    });
    this.reconcile = new SourcedGithubReconcile({
      sources: GithubFeedModule.sources(props),
      reader: props.reader,
      writer: props.writer,
      majorBreaks: new RuleMajorBreakWatch({
        checks: props.watchedChecks,
        attention: props.majorBreakAttention,
        decisions: props.majorBreakDecisions,
      }),
    });
    const syncRequests = new RecordedGithubSyncRequests({
      connections: props.connections,
      requests: props.syncRequests,
    });
    this.syncRequests = syncRequests;
    this.workflows = new GithubReconcileWorkflows({
      reconcile: this.reconcile,
      syncRequests,
      reviewRequests: this.reviewRequests,
      announcement: new LiveGithubFeedAnnouncement(props),
    });
    this.guestWorkflows = new GithubGuestReconcileWorkflows({
      reconcile: this.reconcile,
      reads: this.workflows,
    });
    const reviewStates = ReadPullReviewState.fromRegistry(props);
    for (const handler of GithubFeedWebhookHandlers.for({
      syncRequests,
      workflows: this.workflows,
      permissions: reviewStates,
    })) {
      props.webhookEvents.register(handler);
    }
    const routeSets = GithubFeedRoutes.for({
      ...props,
      workflows: this.workflows,
      reviewStates,
    });
    this.plugin = async (app) => {
      for (const routeSet of routeSets) {
        routeSet.register(app);
      }
    };
  }

  watchReviewRequests(watch: ReviewRequestWatch): void {
    this.reviewRequests.connect(watch);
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

  /** The repositories the module keeps in `database` that nothing else reads: the check jobs, the pull requests, the record writer, the sync requests, the watched checks, what was decided about each failing default-branch workflow, the review snoozes, which workspace each connection belongs to, the review bots and the ticket link rules. */
  static storedIn(props: { database: Database }) {
    return {
      checkJobs: new DrizzleCheckJobRepository(props),
      targets: new DrizzlePullDetailsRepository(props),
      writer: new DrizzleGithubRecordWriter(props),
      syncRequests: new DrizzleSyncRequestRepository(props),
      watchedChecks: new DrizzleWatchedChecksRepository(props),
      majorBreakDecisions: new DrizzleMajorBreakDecisionRepository(props),
      reviewSnoozes: new DrizzleReviewSnoozeRepository(props),
      pullReviewSubmissions: new DrizzlePullReviewSubmissionRepository(props),
      connectionWorkspaces: new DrizzleGithubConnectionWorkspaces(props),
      reviewBots: new DrizzleReviewBotRepository(props),
      ticketLinkRules: new DrizzleTicketLinkRuleRepository(props),
    };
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
            watchedChecks: props.watchedChecks,
          }),
      );
  }
}
