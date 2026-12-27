import { z } from 'zod';
import { NeedsYouMajorBreakAttention } from '#src/agents/services/needs-you-major-break-attention/needs-you-major-break-attention.ts';
import type { UnlinkedAccountRuns } from '#src/connections/contracts/account-unlink/unlinked-account-runs.ts';
import { ConnectionsModule } from '#src/connections/module.ts';
import { DrizzleInstallRequestRepository } from '#src/connections/repositories/install-requests/install-request-repository.ts';
import { DrizzleWebhookDeliveryRepository } from '#src/connections/repositories/webhook-deliveries/webhook-delivery-repository.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import { StoredFollows } from '#src/connections/services/stored-follows/stored-follows.ts';
import { GithubFeedModule } from '#src/github-feed/module.ts';
import { ObjectivesModule } from '#src/objectives/module.ts';
import { DrizzleObjectiveRecordWriter } from '#src/objectives/repositories/objective-records/objective-record-writer.ts';
import type { MissionControlHttpSources } from '#src/platform/exposures/http/__tests__/support/mission-control-http-sources.ts';

const connectedHttpModulesPropsSchema = z.object({
  sources: z.custom<MissionControlHttpSources>(),
  unlinkedRuns: z.custom<() => UnlinkedAccountRuns>(),
});

/** The HTTP modules that read the trackers and code hosts, and the connections they read through. */
export class ConnectedHttpModules {
  readonly githubFeed: GithubFeedModule;
  readonly objectives: ObjectivesModule;
  readonly connections: ConnectionsModule;

  constructor(input: z.input<typeof connectedHttpModulesPropsSchema>) {
    const { sources, unlinkedRuns } =
      connectedHttpModulesPropsSchema.parse(input);
    this.githubFeed = this.feed(sources);
    this.objectives = ConnectedHttpModules.tracked(sources);
    this.connections = this.connected(sources, unlinkedRuns);
  }

  private feed(sources: MissionControlHttpSources): GithubFeedModule {
    return new GithubFeedModule({
      registry: sources.integrations.registry,
      ...sources.workspaces.guards(),
      linkedAccounts: sources.linkedAccounts,
      reader: sources.githubRecords,
      ...GithubFeedModule.storedIn({ database: sources.database }),
      connections: sources.connectionRepository,
      webhookEvents: sources.webhookEvents,
      liveEvents: sources.liveEvents,
      majorBreakAttention: NeedsYouMajorBreakAttention.on({
        database: sources.database,
        liveEvents: sources.liveEvents,
      }),
      guestTokens: sources.vaults.githubGuests,
      ownedGithub: (): OwnedConnections | undefined =>
        this.connections.owned.get('github'),
      reviewBotLogin: sources.config.reviewBotLogin,
    });
  }

  private connected(
    sources: MissionControlHttpSources,
    unlinkedRuns: () => UnlinkedAccountRuns,
  ) {
    return new ConnectionsModule({
      unlinkedRuns,
      registry: sources.integrations.registry,
      identity: sources.auth.identity,
      workspaces: sources.workspaces.workspaces,
      authorization: sources.workspaces.authorization,
      connections: sources.connectionRepository,
      linkedAccounts: sources.linkedAccounts,
      installRequests: new DrizzleInstallRequestRepository({
        database: sources.database,
      }),
      deliveries: new DrizzleWebhookDeliveryRepository({
        database: sources.database,
      }),
      webhookEvents: sources.webhookEvents,
      secret: sources.config.authSecret,
      ...sources.vaults.forConnections(),
      ...new StoredFollows({ database: sources.database }).listenedBy([
        this.objectives,
      ]),
      baseUrl: sources.config.authBaseUrl,
      webOrigin: sources.config.webOrigin,
      listeners: [this.githubFeed, this.objectives],
    });
  }

  private static tracked(sources: MissionControlHttpSources) {
    return new ObjectivesModule({
      identity: sources.auth.identity,
      workspaces: sources.workspaces.workspaces,
      authorization: sources.workspaces.authorization,
      reader: sources.objectiveRecords,
      writer: new DrizzleObjectiveRecordWriter({
        database: sources.database,
      }),
      overlays: sources.objectiveOverlays,
      ...ObjectivesModule.storedIn({
        database: sources.database,
        config: sources.config,
      }),
      ...ObjectivesModule.trackedBy({
        database: sources.database,
        integrations: sources.integrations,
        vaults: sources.vaults,
      }),
      liveEvents: sources.liveEvents,
    });
  }
}
