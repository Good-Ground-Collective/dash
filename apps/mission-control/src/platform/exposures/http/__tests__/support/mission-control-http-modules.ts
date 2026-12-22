/* eslint-disable max-lines -- This file mirrors main.ts, which wires every module, so it grows with each module main.ts lists. */
import { AgentsModule } from '#src/agents/module.ts';
import { DrizzleAgentHeartbeatRepository } from '#src/agents/repositories/agent-heartbeats/agent-heartbeat-repository.ts';
import { DrizzleAgentSessionUsageRepository } from '#src/agents/repositories/agent-session-usage/agent-session-usage-repository.ts';
import { DrizzleAgentSessionRepository } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';
import { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import { NeedsYouMajorBreakAttention } from '#src/agents/services/needs-you-major-break-attention/needs-you-major-break-attention.ts';
import { NeedsYouMentionAttention } from '#src/agents/services/needs-you-mention-attention/needs-you-mention-attention.ts';
import { MissionControlModules } from '#src/mission-control-modules.ts';
import { ServiceAccountHarness } from '#src/auth/__tests__/support/service-account-harness.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { BenchesModule } from '#src/benches/module.ts';
import { DrizzleBenchRepositories } from '#src/benches/repositories/bench-repositories/drizzle-bench-repositories.ts';
import { BriefingModule } from '#src/briefing/module.ts';
import { DrizzleBriefingRepository } from '#src/briefing/repositories/briefings/briefing-repository.ts';
import { DrizzlePersonTimeZoneReader } from '#src/briefing/repositories/people-time-zones/person-time-zone-reader.ts';
import { SourcedBriefingSnapshot } from '#src/briefing/services/briefing-snapshot/briefing-snapshot.ts';
import { DbosBriefingWorkflows } from '#src/briefing/services/briefing-workflows/briefing-workflows.ts';
import { ConnectionsModule } from '#src/connections/module.ts';
import { DrizzleConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import { DrizzleInstallRequestRepository } from '#src/connections/repositories/install-requests/install-request-repository.ts';
import { DrizzleLinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import { DrizzleWebhookDeliveryRepository } from '#src/connections/repositories/webhook-deliveries/webhook-delivery-repository.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import { StoredFollows } from '#src/connections/services/stored-follows/stored-follows.ts';
import { TokenVaults } from '#src/connections/services/token-vaults/token-vaults.ts';
import { InMemoryWebhookEventRegistry } from '#src/connections/services/webhook-event-registry/webhook-event-registry.ts';
import { GithubFeedModule } from '#src/github-feed/module.ts';
import { DrizzleGithubRecordReader } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import { IntegrationsModule } from '#src/integrations/module.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { MentionsModule } from '#src/mentions/module.ts';
import { MemoryModule } from '#src/memory/module.ts';
import { ObjectivesModule } from '#src/objectives/module.ts';
import { DrizzleObjectiveOverlayRepository } from '#src/objectives/repositories/objective-overlays/objective-overlay-repository.ts';
import { DrizzleObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import { DrizzleObjectiveRecordWriter } from '#src/objectives/repositories/objective-records/objective-record-writer.ts';
import { ObjectiveTracking } from '#src/objectives/services/objective-tracking/objective-tracking.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import { DbosStrandedWorkflowRecovery } from '#src/platform/services/workflows/stranded-workflow-recovery.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';
import { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import { PushModule } from '#src/push/module.ts';
import { ArtifactsModule } from '#src/artifacts/module.ts';
import { QuestionsModule } from '#src/questions/module.ts';
import { RendererModule } from '#src/renderer/module.ts';
import { StoredSessionQuestions } from '#src/questions/services/session-questions/stored-session-questions.ts';
import { ReviewPicksModule } from '#src/review-picks/module.ts';
import { inventoryEnvironment } from '#src/platform/exposures/http/__tests__/support/inventory-environment.ts';
import { UnconnectedDatabase } from '#src/platform/exposures/http/__tests__/support/unconnected-database.ts';
import { DrizzleOwnerTimeZoneReader } from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';
import { SummariesModule } from '#src/summaries/module.ts';
import { TasksModule } from '#src/tasks/module.ts';

/**
 * Every HTTP module `apps/mission-control/src/main.ts` serves, listed by `MissionControlModules`, with
 * an unconnected database, Better Auth over its memory adapter, and a development environment
 * with the code host's App configured, since its webhook route exists only then. `main.ts` is the
 * composition root, so a module added there is added here.
 */
export class MissionControlHttpModules {
  readonly config = new AppConfig(inventoryEnvironment);
  private readonly database = new UnconnectedDatabase();
  private readonly servicePrincipals = new DrizzleServicePrincipalRepository({
    database: this.database,
  });
  private readonly agentSessions = new DrizzleAgentSessionRepository({
    database: this.database,
  });
  private readonly auth = new ServiceAccountHarness().auth;
  private readonly integrations = new IntegrationsModule({
    githubApp: this.config.githubApp,
  });
  private readonly connectionRepository = new DrizzleConnectionRepository({
    database: this.database,
  });
  private readonly linkedAccounts = new DrizzleLinkedAccountRepository({
    database: this.database,
  });
  private readonly webhookEvents = new InMemoryWebhookEventRegistry();
  private readonly vaults = new TokenVaults({
    database: this.database,
    secrets: this.config,
  });
  private readonly githubRecords = new DrizzleGithubRecordReader({
    database: this.database,
  });
  private readonly liveEvents = new InProcessLiveEvents();
  private readonly sessionQuestions = StoredSessionQuestions.on({
    database: this.database,
    liveEvents: this.liveEvents,
  });
  private readonly githubFeed = new GithubFeedModule({
    registry: this.integrations.registry,
    identity: this.auth.identity,
    linkedAccounts: this.linkedAccounts,
    reader: this.githubRecords,
    ...GithubFeedModule.storedIn({ database: this.database }),
    connections: this.connectionRepository,
    webhookEvents: this.webhookEvents,
    liveEvents: this.liveEvents,
    majorBreakAttention: NeedsYouMajorBreakAttention.on({
      database: this.database,
      liveEvents: this.liveEvents,
    }),
    guestTokens: this.vaults.githubGuests,
    ownedGithub: (): OwnedConnections | undefined =>
      this.connections.owned.get('github'),
    reviewBotLogin: this.config.reviewBotLogin,
  });
  private readonly objectiveRecords = new DrizzleObjectiveRecordReader({
    database: this.database,
  });
  private readonly objectiveOverlays = new DrizzleObjectiveOverlayRepository({
    database: this.database,
  });
  private readonly objectives = new ObjectivesModule({
    identity: this.auth.identity,
    reader: this.objectiveRecords,
    writer: new DrizzleObjectiveRecordWriter({ database: this.database }),
    overlays: this.objectiveOverlays,
    ...ObjectivesModule.storedIn({ database: this.database }),
    tracking: ObjectiveTracking.on({
      database: this.database,
      integrations: this.integrations,
      vaults: this.vaults,
    }),
    liveEvents: this.liveEvents,
  });
  private readonly connections = new ConnectionsModule({
    registry: this.integrations.registry,
    identity: this.auth.identity,
    connections: this.connectionRepository,
    linkedAccounts: this.linkedAccounts,
    installRequests: new DrizzleInstallRequestRepository({
      database: this.database,
    }),
    deliveries: new DrizzleWebhookDeliveryRepository({
      database: this.database,
    }),
    webhookEvents: this.webhookEvents,
    secret: this.config.authSecret,
    projectsTokenVault: this.vaults.projectsTokens,
    jiraSiteVault: this.vaults.jiraSites,
    githubGuestVault: this.vaults.githubGuests,
    ...new StoredFollows({ database: this.database }).listenedBy([
      this.objectives,
    ]),
    baseUrl: this.config.authBaseUrl,
    webOrigin: this.config.webOrigin,
    listeners: [this.githubFeed, this.objectives],
  });
  private readonly ownerTimeZone = new DrizzleOwnerTimeZoneReader({
    database: this.database,
  });
  private readonly summaries = SummariesModule.on({
    database: this.database,
    config: this.config,
    ownerTimeZone: this.ownerTimeZone,
    identity: this.auth.identity,
    sessions: this.agentSessions,
    principals: this.servicePrincipals,
    liveEvents: this.liveEvents,
  });
  private readonly agents = new AgentsModule({
    authentication: this.auth.agentAuthentication,
    identity: this.auth.identity,
    heartbeatRepository: new DrizzleAgentHeartbeatRepository({
      database: this.database,
    }),
    sessionRepository: this.agentSessions,
    usageRepository: new DrizzleAgentSessionUsageRepository({
      database: this.database,
    }),
    needsYouRepository: new DrizzleNeedsYouItemRepository({
      database: this.database,
    }),
    liveEvents: this.liveEvents,
    principals: this.servicePrincipals,
    summaries: this.summaries.requests,
    sessionQuestions: this.sessionQuestions,
  });
  private readonly benches = new BenchesModule({
    authentication: this.auth.agentAuthentication,
    identity: this.auth.identity,
    liveEvents: this.liveEvents,
    ...DrizzleBenchRepositories.on(this.database),
    principals: this.servicePrincipals,
    sessionRepository: this.agentSessions,
  });
  private readonly briefings = new DrizzleBriefingRepository({
    database: this.database,
  });
  private readonly briefing = new BriefingModule({
    briefings: this.briefings,
    ownerTimeZone: this.ownerTimeZone,
    workflows: new DbosBriefingWorkflows({
      briefings: this.briefings,
      ownerTimeZone: this.ownerTimeZone,
      people: new DrizzlePersonTimeZoneReader({ database: this.database }),
      snapshot: new SourcedBriefingSnapshot({
        objectives: this.objectiveRecords,
        overlays: this.objectiveOverlays,
        github: this.githubRecords,
        sessions: this.agentSessions,
        principals: this.servicePrincipals,
      }),
      liveEvents: this.liveEvents,
      generation: null,
    }),
    identity: this.auth.identity,
    settings: this.config.briefing,
  });
  private readonly push = PushModule.on({
    database: this.database,
    liveEvents: this.liveEvents,
    auth: this.auth,
    webOrigin: this.config.webOrigin,
    webPush: this.config.webPush,
  });
  private readonly mentions = MentionsModule.on({
    database: this.database,
    integrations: this.integrations,
    vaults: this.vaults,
    connections: this.connectionRepository,
    webhookEvents: this.webhookEvents,
    attention: NeedsYouMentionAttention.on({
      database: this.database,
      liveEvents: this.liveEvents,
    }),
    identity: this.auth.identity,
    settings: this.config.mentions,
  });
  private readonly reviewPicks = ReviewPicksModule.on({
    database: this.database,
    config: this.config,
    liveEvents: this.liveEvents,
    feed: this.githubFeed,
    identity: this.auth.identity,
  });

  private readonly artifacts = ArtifactsModule.on({
    database: this.database,
    settings: this.config.artifactStorage,
    auth: this.auth,
    liveEvents: this.liveEvents,
  });
  private readonly memory = MemoryModule.on({
    database: this.database,
    auth: this.auth,
    liveEvents: this.liveEvents,
  });
  private readonly questions = QuestionsModule.on({
    database: this.database,
    auth: this.auth,
    liveEvents: this.liveEvents,
    artifacts: this.artifacts,
    webOrigin: this.config.webOrigin,
    memory: this.memory,
  });
  private readonly composed: MissionControlModules;

  constructor() {
    for (const handler of this.objectives.webhookHandlers) {
      this.webhookEvents.register(handler);
    }
    const strandedWorkflows = new DbosStrandedWorkflowRecovery();
    this.composed = new MissionControlModules({
      config: this.config,
      database: this.database,
      workflows: new DbosWorkflowRuntime({
        databaseUrl: this.config.databaseUrl,
        logLevel: this.config.logLevel,
        recovery: strandedWorkflows,
      }),
      strandedWorkflows,
      liveEvents: this.liveEvents,
      servicePrincipals: this.servicePrincipals,
      connectionRepository: this.connectionRepository,
      auth: this.auth,
      agents: this.agents,
      benches: this.benches,
      connections: this.connections,
      githubFeed: this.githubFeed,
      objectives: this.objectives,
      briefing: this.briefing,
      push: this.push,
      artifacts: this.artifacts,
      summaries: this.summaries,
      mentions: this.mentions,
      reviewPicks: this.reviewPicks,
      questions: this.questions,
      renderer: RendererModule.on({
        auth: this.auth,
        artifacts: this.artifacts,
        verdicts: this.questions.artifactVerdicts,
      }),
      memory: this.memory,
      tasks: TasksModule.on({
        database: this.database,
        auth: this.auth,
        liveEvents: this.liveEvents,
        sessionQuestions: this.sessionQuestions,
        store: this.artifacts.store,
      }),
    });
  }

  /** The modules in the order `main.ts` lists them. */
  modules(): readonly HttpModule[] {
    return this.composed.httpModules;
  }
}
