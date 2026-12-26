import { AgentProfilesModule } from '#src/agent-profiles/module.ts';
import { AgentSecretCiphers } from '#src/connections/services/agent-secret-ciphers/agent-secret-ciphers.ts';
import { AgentsModule } from '#src/agents/module.ts';
import { DrizzleAgentHeartbeatRepository } from '#src/agents/repositories/agent-heartbeats/agent-heartbeat-repository.ts';
import { DrizzleAgentSessionUsageRepository } from '#src/agents/repositories/agent-session-usage/agent-session-usage-repository.ts';
import { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import { NeedsYouMajorBreakAttention } from '#src/agents/services/needs-you-major-break-attention/needs-you-major-break-attention.ts';
import { MissionControlModules } from '#src/mission-control-modules.ts';
import { BenchesModule } from '#src/benches/module.ts';
import { DrizzleBenchRepositories } from '#src/benches/repositories/bench-repositories/drizzle-bench-repositories.ts';
import { BriefingModule } from '#src/briefing/module.ts';
import { DrizzleBriefingRepository } from '#src/briefing/repositories/briefings/briefing-repository.ts';
import { DrizzlePersonTimeZoneReader } from '#src/briefing/repositories/people-time-zones/person-time-zone-reader.ts';
import { SourcedBriefingSnapshot } from '#src/briefing/services/briefing-snapshot/briefing-snapshot.ts';
import { DbosBriefingWorkflows } from '#src/briefing/services/briefing-workflows/briefing-workflows.ts';
import { ConnectionsModule } from '#src/connections/module.ts';
import { DrizzleInstallRequestRepository } from '#src/connections/repositories/install-requests/install-request-repository.ts';
import { DrizzleWebhookDeliveryRepository } from '#src/connections/repositories/webhook-deliveries/webhook-delivery-repository.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import { StoredFollows } from '#src/connections/services/stored-follows/stored-follows.ts';
import { GithubFeedModule } from '#src/github-feed/module.ts';
import { MemoryModule } from '#src/memory/module.ts';
import { ObjectivesModule } from '#src/objectives/module.ts';
import { DrizzleObjectiveRecordWriter } from '#src/objectives/repositories/objective-records/objective-record-writer.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import { DbosStrandedWorkflowRecovery } from '#src/platform/services/workflows/stranded-workflow-recovery.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';
import { ArtifactsModule } from '#src/artifacts/module.ts';
import { QuestionsModule } from '#src/questions/module.ts';
import { RendererModule } from '#src/renderer/module.ts';
import { AttentionHttpModules } from '#src/platform/exposures/http/__tests__/support/attention-http-modules.ts';
import { SummariesModule } from '#src/summaries/module.ts';
import { TasksModule } from '#src/tasks/module.ts';
import { MissionControlHttpSources } from '#src/platform/exposures/http/__tests__/support/mission-control-http-sources.ts';
import { DrizzleSessionStarters } from '#src/tasks/repositories/session-starters/session-starters.ts';

/**
 * Every HTTP module `apps/mission-control/src/main.ts` serves, listed by `MissionControlModules`, with
 * an unconnected database, Better Auth over its memory adapter, and a development environment
 * with the code host's App configured, since its webhook route exists only then. `main.ts` is the
 * composition root, so a module added there is added here.
 */
export class MissionControlHttpModules {
  readonly sources = new MissionControlHttpSources();
  readonly config = this.sources.config;
  private readonly githubFeed = new GithubFeedModule({
    registry: this.sources.integrations.registry,
    ...this.sources.workspaces.guards(),
    linkedAccounts: this.sources.linkedAccounts,
    reader: this.sources.githubRecords,
    ...GithubFeedModule.storedIn({ database: this.sources.database }),
    connections: this.sources.connectionRepository,
    webhookEvents: this.sources.webhookEvents,
    liveEvents: this.sources.liveEvents,
    majorBreakAttention: NeedsYouMajorBreakAttention.on({
      database: this.sources.database,
      liveEvents: this.sources.liveEvents,
    }),
    guestTokens: this.sources.vaults.githubGuests,
    ownedGithub: (): OwnedConnections | undefined =>
      this.connections.owned.get('github'),
    reviewBotLogin: this.sources.config.reviewBotLogin,
  });
  private readonly objectives = new ObjectivesModule({
    identity: this.sources.auth.identity,
    workspaces: this.sources.workspaces.workspaces,
    authorization: this.sources.workspaces.authorization,
    reader: this.sources.objectiveRecords,
    writer: new DrizzleObjectiveRecordWriter({
      database: this.sources.database,
    }),
    overlays: this.sources.objectiveOverlays,
    ...ObjectivesModule.storedIn({ database: this.sources.database }),
    ...ObjectivesModule.trackedBy({
      database: this.sources.database,
      integrations: this.sources.integrations,
      vaults: this.sources.vaults,
    }),
    liveEvents: this.sources.liveEvents,
  });
  private readonly connections = new ConnectionsModule({
    registry: this.sources.integrations.registry,
    identity: this.sources.auth.identity,
    workspaces: this.sources.workspaces.workspaces,
    authorization: this.sources.workspaces.authorization,
    connections: this.sources.connectionRepository,
    linkedAccounts: this.sources.linkedAccounts,
    installRequests: new DrizzleInstallRequestRepository({
      database: this.sources.database,
    }),
    deliveries: new DrizzleWebhookDeliveryRepository({
      database: this.sources.database,
    }),
    webhookEvents: this.sources.webhookEvents,
    secret: this.sources.config.authSecret,
    projectsTokenVault: this.sources.vaults.projectsTokens,
    jiraSiteVault: this.sources.vaults.jiraSites,
    githubGuestVault: this.sources.vaults.githubGuests,
    ...new StoredFollows({ database: this.sources.database }).listenedBy([
      this.objectives,
    ]),
    baseUrl: this.sources.config.authBaseUrl,
    webOrigin: this.sources.config.webOrigin,
    listeners: [this.githubFeed, this.objectives],
  });
  private readonly summaries = SummariesModule.on({
    database: this.sources.database,
    config: this.sources.config,
    ownerTimeZone: this.sources.ownerTimeZone,
    identity: this.sources.auth.identity,
    sessions: this.sources.agentSessions,
    principals: this.sources.servicePrincipals,
    liveEvents: this.sources.liveEvents,
  });
  private readonly agents = new AgentsModule({
    authentication: this.sources.auth.agentAuthentication,
    identity: this.sources.auth.identity,
    workspaces: this.sources.workspaces.workspaces,
    heartbeatRepository: new DrizzleAgentHeartbeatRepository({
      database: this.sources.database,
    }),
    sessionRepository: this.sources.agentSessions,
    usageRepository: new DrizzleAgentSessionUsageRepository({
      database: this.sources.database,
    }),
    needsYouRepository: new DrizzleNeedsYouItemRepository({
      database: this.sources.database,
    }),
    liveEvents: this.sources.liveEvents,
    principals: this.sources.servicePrincipals,
    summaries: this.summaries.requests,
    sessionQuestions: this.sources.sessionQuestions,
    starters: new DrizzleSessionStarters({ database: this.sources.database }),
  });
  private readonly benches = new BenchesModule({
    authentication: this.sources.auth.agentAuthentication,
    identity: this.sources.auth.identity,
    workspaces: this.sources.workspaces.workspaces,
    liveEvents: this.sources.liveEvents,
    ...DrizzleBenchRepositories.on(this.sources.database),
    principals: this.sources.servicePrincipals,
    sessionRepository: this.sources.agentSessions,
  });
  private readonly briefings = new DrizzleBriefingRepository({
    database: this.sources.database,
  });
  private readonly briefing = new BriefingModule({
    briefings: this.briefings,
    ownerTimeZone: this.sources.ownerTimeZone,
    workflows: new DbosBriefingWorkflows({
      briefings: this.briefings,
      ownerTimeZone: this.sources.ownerTimeZone,
      people: new DrizzlePersonTimeZoneReader({
        database: this.sources.database,
      }),
      snapshot: new SourcedBriefingSnapshot({
        objectives: this.sources.objectiveRecords,
        overlays: this.sources.objectiveOverlays,
        github: this.sources.githubRecords,
        sessions: this.sources.agentSessions,
        principals: this.sources.servicePrincipals,
        linkedAccounts: this.sources.linkedAccounts,
      }),
      workspaces: this.sources.workspaces.workspaces,
      liveEvents: this.sources.liveEvents,
      generation: null,
    }),
    identity: this.sources.auth.identity,
    workspaces: this.sources.workspaces.workspaces,
    settings: this.sources.config.briefing,
  });
  private readonly attention = new AttentionHttpModules({
    database: this.sources.database,
    liveEvents: this.sources.liveEvents,
    auth: this.sources.auth,
    config: this.sources.config,
    integrations: this.sources.integrations,
    vaults: this.sources.vaults,
    connections: this.sources.connectionRepository,
    webhookEvents: this.sources.webhookEvents,
    githubFeed: this.githubFeed,
    workspaces: this.sources.workspaces.workspaces,
  });

  private readonly artifacts = ArtifactsModule.on({
    database: this.sources.database,
    settings: this.sources.config.artifactStorage,
    auth: this.sources.auth,
    liveEvents: this.sources.liveEvents,
    workspaces: this.sources.workspaces.workspaces,
  });
  private readonly memory = MemoryModule.on({
    database: this.sources.database,
    auth: this.sources.auth,
    liveEvents: this.sources.liveEvents,
    workspaces: this.sources.workspaces.workspaces,
  });
  private readonly questions = QuestionsModule.on({
    database: this.sources.database,
    auth: this.sources.auth,
    liveEvents: this.sources.liveEvents,
    artifacts: this.artifacts,
    webOrigin: this.sources.config.webOrigin,
    memory: this.memory,
    workspaces: this.sources.workspaces.workspaces,
    starters: new DrizzleSessionStarters({ database: this.sources.database }),
  });
  private readonly agentProfiles = AgentProfilesModule.on({
    database: this.sources.database,
    auth: this.sources.auth,
    ...this.sources.workspaces.guards(),
    liveEvents: this.sources.liveEvents,
    servicePrincipals: this.sources.servicePrincipals,
    ciphers: new AgentSecretCiphers({ secrets: this.sources.config }),
    minting: this.sources.integrations.githubAppMinting,
  });
  private readonly composed: MissionControlModules;

  constructor() {
    for (const handler of this.objectives.webhookHandlers) {
      this.sources.webhookEvents.register(handler);
    }

    const strandedWorkflows = new DbosStrandedWorkflowRecovery();
    this.composed = new MissionControlModules({
      config: this.sources.config,
      database: this.sources.database,
      workflows: new DbosWorkflowRuntime({
        databaseUrl: this.sources.config.databaseUrl,
        logLevel: this.sources.config.logLevel,
        recovery: strandedWorkflows,
      }),
      strandedWorkflows,
      liveEvents: this.sources.liveEvents,
      servicePrincipals: this.sources.servicePrincipals,
      connectionRepository: this.sources.connectionRepository,
      auth: this.sources.auth,
      workspaces: this.sources.workspaces,
      agents: this.agents,
      agentProfiles: this.agentProfiles,
      benches: this.benches,
      connections: this.connections,
      githubFeed: this.githubFeed,
      objectives: this.objectives,
      briefing: this.briefing,
      push: this.attention.push,
      artifacts: this.artifacts,
      summaries: this.summaries,
      mentions: this.attention.mentions,
      reviewPicks: this.attention.reviewPicks,
      questions: this.questions,
      renderer: RendererModule.on({
        auth: this.sources.auth,
        artifacts: this.artifacts,
        verdicts: this.questions.artifactVerdicts,
      }),
      memory: this.memory,
      tasks: TasksModule.on({
        database: this.sources.database,
        auth: this.sources.auth,
        workspaces: this.sources.workspaces.workspaces,
        liveEvents: this.sources.liveEvents,
        membershipChanges: this.sources.workspaces.membershipChanges,
        sessionQuestions: this.sources.sessionQuestions,
        store: this.artifacts.store,
        agents: this.agentProfiles.lookup,
        tokenSelection: this.agentProfiles.tokenSelection,
        tokenRunReports: this.agentProfiles.tokenRunReports,
        runCredentialIssuer: this.agentProfiles.runCredentialIssuer,
      }),
    });
  }

  /** The modules in the order `main.ts` lists them. */
  modules(): readonly HttpModule[] {
    return this.composed.httpModules;
  }
}
