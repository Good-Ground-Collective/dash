import {
  activityFeedCapability,
  type Capabilities,
  checkJobLogsCapability,
  type Capability,
  CapabilitySet,
  InMemoryIntegrationRegistry,
  guestActivityFeedCapability,
  guestPullRequestDetailsCapability,
  guestPullRequestDiffCapability,
  guestPullRequestReviewCapability,
  type Integration,
  installationPermissionsCapability,
  pullRequestDetailsCapability,
  pullRequestDiffCapability,
  pullRequestReviewCapability,
} from '@dash/integrations-core';

import { InMemoryNeedsYouItems } from '#src/agents/__tests__/support/in-memory-needs-you-items.ts';
import { NeedsYouMajorBreakAttention } from '#src/agents/services/needs-you-major-break-attention/needs-you-major-break-attention.ts';
import type { PrincipalSession } from '#src/auth/services/identity/identity.ts';
import {
  InMemoryConnectionRepository,
  InMemoryLinkedAccountRepository,
} from '#src/connections/__tests__/support/in-memory-connections.ts';
import { InMemoryWebhookEventRegistry } from '#src/connections/services/webhook-event-registry/webhook-event-registry.ts';
import { FakeGuestPullDetails } from '#src/github-feed/__tests__/support/pull-details/fake-guest-pull-details.ts';
import { FakeGuestPullDiff } from '#src/github-feed/__tests__/support/pull-diff/fake-guest-pull-diff.ts';
import { FakePullDiff } from '#src/github-feed/__tests__/support/pull-diff/fake-pull-diff.ts';
import { FakeInstallationPermissions } from '#src/github-feed/__tests__/support/pull-reviews/fake-installation-permissions.ts';
import { FakeReviewWriter } from '#src/github-feed/__tests__/support/pull-reviews/fake-review-writers.ts';
import { InMemoryPullReviewSubmissions } from '#src/github-feed/__tests__/support/pull-reviews/in-memory-pull-review-submissions.ts';
import { RecordingGuestTokens } from '#src/github-feed/__tests__/support/pull-reviews/recording-guest-tokens.ts';
import { FakeOwnedGrants } from '#src/github-feed/__tests__/support/pull-reviews/fake-owned-grants.ts';
import { FakePullDetails } from '#src/github-feed/__tests__/support/pull-details/fake-pull-details.ts';
import { InMemoryPullDetails } from '#src/github-feed/__tests__/support/pull-details/in-memory-pull-details.ts';
import { FakeCheckJobLogs } from '#src/github-feed/__tests__/support/fake-check-job-logs.ts';
import {
  FakeActivityFeed,
  fixedNow,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { FakeGuestActivityFeed } from '#src/github-feed/__tests__/support/guest-github-support.ts';
import { InMemoryGithubRecords } from '#src/github-feed/__tests__/support/in-memory-github-records.ts';
import { InMemoryMajorBreakDecisions } from '#src/github-feed/repositories/major-break-decisions/__tests__/support/in-memory-major-break-decisions.ts';
import { InMemoryGithubConnectionOwnership } from '#src/github-feed/repositories/connection-ownership/__tests__/support/in-memory-github-connection-ownership.ts';
import { InMemoryReviewBots } from '#src/github-feed/repositories/review-bots/__tests__/support/in-memory-review-bots.ts';
import { InMemoryTicketLinkRules } from '#src/github-feed/repositories/ticket-link-rules/__tests__/support/in-memory-ticket-link-rules.ts';
import { InMemoryReviewSnoozes } from '#src/github-feed/repositories/review-snoozes/__tests__/support/in-memory-review-snoozes.ts';
import { InMemorySyncRequestRepository } from '#src/github-feed/__tests__/support/in-memory-sync-requests.ts';
import { InMemoryWatchedChecks } from '#src/github-feed/__tests__/support/in-memory-watched-checks.ts';
import { GithubFeedModule } from '#src/github-feed/module.ts';
import { OwnedGithubSource } from '#src/github-feed/services/owned-github-source/owned-github-source.ts';
import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { ZodFastifyInstance } from '#src/platform/contracts/http-module.ts';
import { HttpServer } from '#src/platform/exposures/http/http-server.ts';
import { BrowserOrigin } from '#src/platform/exposures/http/__tests__/support/browser-origin.ts';

/** Offers the fake activity feeds, check job logs, pull request details and pull request diffs as the `github` provider. */
class FakeIntegration implements Integration {
  readonly id = 'github';
  readonly provider = 'github';
  private readonly capabilities: Capabilities;

  constructor(props: {
    feed: FakeActivityFeed;
    jobs: FakeCheckJobLogs;
    guestFeed: FakeGuestActivityFeed;
    pullDetails: FakePullDetails;
    guestPullDetails: FakeGuestPullDetails;
    pullDiff: FakePullDiff;
    guestPullDiff: FakeGuestPullDiff;
    permissions: FakeInstallationPermissions;
    ownedReviews: FakeReviewWriter;
    guestReviews: FakeReviewWriter;
  }) {
    this.capabilities = CapabilitySet.empty()
      .with(activityFeedCapability, props.feed)
      .with(checkJobLogsCapability, props.jobs)
      .with(guestActivityFeedCapability, props.guestFeed)
      .with(pullRequestDetailsCapability, props.pullDetails)
      .with(guestPullRequestDetailsCapability, props.guestPullDetails)
      .with(pullRequestDiffCapability, props.pullDiff)
      .with(guestPullRequestDiffCapability, props.guestPullDiff)
      .with(installationPermissionsCapability, props.permissions)
      .with(pullRequestReviewCapability, props.ownedReviews)
      .with(guestPullRequestReviewCapability, props.guestReviews);
  }

  capability<T extends object>(capability: Capability<T>): T | undefined {
    return this.capabilities.get(capability);
  }
}

/**
 * The GitHub feed module over in-memory rows and a fake provider feed. A `session=<user id>`
 * cookie signs that person in. With `guests`, guest connections are read with the tokens in
 * `guestTokens`.
 */
export class GithubFeedHarness {
  readonly feed = new FakeActivityFeed();
  readonly jobs = new FakeCheckJobLogs();
  readonly guestFeed = new FakeGuestActivityFeed();
  readonly pullDetails = new FakePullDetails();
  readonly guestPullDetails = new FakeGuestPullDetails();
  readonly pullDiff = new FakePullDiff();
  readonly guestPullDiff = new FakeGuestPullDiff();
  readonly permissions = new FakeInstallationPermissions();
  readonly ownedGrants = new FakeOwnedGrants();
  readonly guestTokens = new RecordingGuestTokens();
  readonly ownedReviews = new FakeReviewWriter();
  readonly guestReviews = new FakeReviewWriter();
  readonly reviewSubmissions = new InMemoryPullReviewSubmissions();
  readonly records = new InMemoryGithubRecords();
  readonly linkedAccounts = new InMemoryLinkedAccountRepository();
  readonly webhookEvents = new InMemoryWebhookEventRegistry();
  readonly connections = new InMemoryConnectionRepository();
  readonly syncRequests = new InMemorySyncRequestRepository();
  readonly watchedChecks = new InMemoryWatchedChecks();
  readonly majorBreakDecisions = new InMemoryMajorBreakDecisions();
  readonly reviewSnoozes = new InMemoryReviewSnoozes();
  readonly connectionOwnership = new InMemoryGithubConnectionOwnership({
    records: this.records,
  });
  readonly reviewBots = new InMemoryReviewBots();
  readonly ticketLinkRules = new InMemoryTicketLinkRules();
  readonly needsYou = new InMemoryNeedsYouItems();
  readonly liveEvents = new InProcessLiveEvents();
  readonly published: LiveEvent[] = [];
  readonly module: GithubFeedModule;
  private app: ZodFastifyInstance | undefined;

  constructor(props: { guests?: boolean } = {}) {
    this.liveEvents.subscribe((event) => this.published.push(event));
    this.module = new GithubFeedModule({
      registry: new InMemoryIntegrationRegistry({
        integrations: [
          new FakeIntegration({
            feed: this.feed,
            jobs: this.jobs,
            guestFeed: this.guestFeed,
            pullDetails: this.pullDetails,
            guestPullDetails: this.guestPullDetails,
            pullDiff: this.pullDiff,
            guestPullDiff: this.guestPullDiff,
            permissions: this.permissions,
            ownedReviews: this.ownedReviews,
            guestReviews: this.guestReviews,
          }),
        ],
      }),
      identity: {
        session: async ({ headers }): Promise<PrincipalSession | null> => {
          const userId = /session=(?<id>[\w-]+)/u.exec(
            headers.get('cookie') ?? '',
          )?.groups?.['id'];
          return userId === undefined
            ? null
            : {
                principalId: userId,
                kind: 'user',
                expiresAt: fixedNow,
                workspaceId: null,
              };
        },
      },
      linkedAccounts: this.linkedAccounts,
      reader: this.records,
      checkJobs: this.records,
      targets: new InMemoryPullDetails({ records: this.records }),
      writer: this.records,
      connections: this.connections,
      syncRequests: this.syncRequests,
      watchedChecks: this.watchedChecks,
      majorBreakDecisions: this.majorBreakDecisions,
      reviewSnoozes: this.reviewSnoozes,
      pullReviewSubmissions: this.reviewSubmissions,
      connectionOwnership: this.connectionOwnership,
      reviewBots: this.reviewBots,
      ticketLinkRules: this.ticketLinkRules,
      webhookEvents: this.webhookEvents,
      liveEvents: this.liveEvents,
      majorBreakAttention: new NeedsYouMajorBreakAttention({
        items: this.needsYou,
        liveEvents: this.liveEvents,
      }),
      guestTokens: props.guests === true ? this.guestTokens : null,
      ownedGithub: () => this.ownedGrants,
      reviewBotLogin: 'ggc-flight-rules-review',
    });
  }

  /** A source that reads the fake provider feed for the linked person, outside the module. */
  ownedSource(): OwnedGithubSource {
    return new OwnedGithubSource({
      feed: this.feed,
      linkedAccounts: this.linkedAccounts,
      watchedChecks: this.watchedChecks,
    });
  }

  /** Links `login` as the person's GitHub account. The sealed token is never opened by the feed. */
  async link(props: { userId: string; login: string }): Promise<this> {
    await this.linkedAccounts.save({
      userId: props.userId,
      account: {
        provider: 'github',
        externalId: `id-${props.login}`,
        url: `https://github.com/${props.login}`,
        login: props.login,
        kind: 'user',
      },
      sealedAccessToken: 'sealed',
      accessTokenExpiresAt: null,
      sealedRefreshToken: null,
      refreshTokenExpiresAt: null,
    });
    return this;
  }

  async start(): Promise<ZodFastifyInstance> {
    this.app ??= await new HttpServer({
      config: {
        corsOrigins: [BrowserOrigin.DASH_ORIGIN],
        environment: 'test',
        logLevel: 'silent',
      },
      modules: [BrowserOrigin.stamping(BrowserOrigin.DASH_ORIGIN), this.module],
    }).build();
    return this.app;
  }

  async stop(): Promise<void> {
    await this.app?.close();
    this.app = undefined;
  }

  static cookie(userId: string) {
    return { cookie: `session=${userId}` };
  }
}
