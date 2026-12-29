import { AgentProfilesModule } from '#src/agent-profiles/module.ts';
import { AgentsModule } from '#src/agents/module.ts';
import { DrizzleAgentHeartbeatRepository } from '#src/agents/repositories/agent-heartbeats/agent-heartbeat-repository.ts';
import { DrizzleAgentSessionUsageRepository } from '#src/agents/repositories/agent-session-usage/agent-session-usage-repository.ts';
import { DrizzleAgentSessionRepository } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';
import { NeedsYouMajorBreakAttention } from '#src/agents/services/needs-you-major-break-attention/needs-you-major-break-attention.ts';
import { NeedsYouMentionAttention } from '#src/agents/services/needs-you-mention-attention/needs-you-mention-attention.ts';
import { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import { AuthModule } from '#src/auth/module.ts';
import { DrizzleAuthStore } from '#src/auth/repositories/auth-store/auth-store.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { StoredDeviceRegistry } from '#src/auth/services/device-registry/device-registry.ts';
import { deviceBearerPattern } from '#src/auth/services/identity/identity.ts';
import { BenchesModule } from '#src/benches/module.ts';
import { DrizzleBenchRepositories } from '#src/benches/repositories/bench-repositories/drizzle-bench-repositories.ts';
import { BriefingModule } from '#src/briefing/module.ts';
import { DrizzlePersonTimeZoneReader } from '#src/briefing/repositories/people-time-zones/person-time-zone-reader.ts';
import { SourcedBriefingSnapshot } from '#src/briefing/services/briefing-snapshot/briefing-snapshot.ts';
import { DbosBriefingWorkflows } from '#src/briefing/services/briefing-workflows/briefing-workflows.ts';
import { OpenAiBriefingWriter } from '#src/briefing/services/briefing-writer/briefing-writer.ts';
import { DrizzleBriefingRepository } from '#src/briefing/repositories/briefings/briefing-repository.ts';
import { DrizzleOwnerTimeZoneReader } from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';
import { ConnectionsModule } from '#src/connections/module.ts';
import { DrizzleConnectionRepository } from '#src/connections/repositories/connections/connection-repository.ts';
import { DrizzleInstallRequestRepository } from '#src/connections/repositories/install-requests/install-request-repository.ts';
import { DrizzleLinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import { DrizzleWebhookDeliveryRepository } from '#src/connections/repositories/webhook-deliveries/webhook-delivery-repository.ts';
import { StoredFollows } from '#src/connections/services/stored-follows/stored-follows.ts';
import type { OwnedConnections } from '#src/connections/services/owned-connections/owned-connections.ts';
import { AgentSecretCiphers } from '#src/connections/services/agent-secret-ciphers/agent-secret-ciphers.ts';
import { TokenVaults } from '#src/connections/services/token-vaults/token-vaults.ts';
import { InMemoryWebhookEventRegistry } from '#src/connections/services/webhook-event-registry/webhook-event-registry.ts';
import { GithubFeedModule } from '#src/github-feed/module.ts';
import { DrizzleGithubRecordReader } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import { MentionsModule } from '#src/mentions/module.ts';
import { MemoryModule } from '#src/memory/module.ts';
import { IntegrationsModule } from '#src/integrations/module.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { ObjectivesModule } from '#src/objectives/module.ts';
import { DrizzleObjectiveOverlayRepository } from '#src/objectives/repositories/objective-overlays/objective-overlay-repository.ts';
import { DrizzleObjectiveRecordReader } from '#src/objectives/repositories/objective-records/objective-record-reader.ts';
import { DrizzleObjectiveRecordWriter } from '#src/objectives/repositories/objective-records/objective-record-writer.ts';
import { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import { MissionControlModules } from '#src/mission-control-modules.ts';
import { PlatformModule } from '#src/platform/module.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { DbosStrandedWorkflowRecovery } from '#src/platform/services/workflows/stranded-workflow-recovery.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';
import { WorkflowRuntimeConfig } from '#src/platform/services/workflows/workflow-runtime.config.ts';
import { QuestionsModule } from '#src/questions/module.ts';
import { RendererModule } from '#src/renderer/module.ts';
import { StoredSessionQuestions } from '#src/questions/services/session-questions/stored-session-questions.ts';
import { ArtifactsModule } from '#src/artifacts/module.ts';
import { PushModule } from '#src/push/module.ts';
import { ReviewPicksModule } from '#src/review-picks/module.ts';
import { SummariesModule } from '#src/summaries/module.ts';
import { TasksModule } from '#src/tasks/module.ts';
import { DrizzleSessionStarters } from '#src/tasks/repositories/session-starters/session-starters.ts';
import { SettingsWorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import { WorkspacesModule } from '#src/workspaces/module.ts';

const config = AppConfig.fromEnvironment();
const database = new PostgresDatabase({ url: config.databaseUrl });
const strandedWorkflows = new DbosStrandedWorkflowRecovery();
const workflows = new DbosWorkflowRuntime({
  databaseUrl: config.databaseUrl,
  logLevel: config.logLevel,
  forceLatestVersion:
    WorkflowRuntimeConfig.fromEnvironment().forceLatestVersion,
  recovery: strandedWorkflows,
});
const servicePrincipals = new DrizzleServicePrincipalRepository({ database });
const agentSessions = new DrizzleAgentSessionRepository({ database });
const auth = new AuthModule({
  store: new DrizzleAuthStore({ database }),
  servicePrincipalRepository: servicePrincipals,
  secret: config.authSecret,
  baseUrl: config.authBaseUrl,
  webOrigin: config.webOrigin,
  trustedOrigins: config.corsOrigins,
  secureCookies: config.secureCookies,
  apiKeyPrefix: config.apiKeyPrefix,
  deviceRegistry: StoredDeviceRegistry.on({ database }),
});
const workspaces = WorkspacesModule.on({ database, auth, config });
const integrations = new IntegrationsModule({ githubApp: config.githubApp });
const connectionRepository = new DrizzleConnectionRepository({ database });
const linkedAccounts = new DrizzleLinkedAccountRepository({ database });
const webhookEvents = new InMemoryWebhookEventRegistry();
const vaults = new TokenVaults({ database, secrets: config });
const githubRecords = new DrizzleGithubRecordReader({ database });
const liveEvents = new InProcessLiveEvents();
const githubFeed = new GithubFeedModule({
  registry: integrations.registry,
  ...workspaces.guards(),
  linkedAccounts,
  reader: githubRecords,
  ...GithubFeedModule.storedIn({ database }),
  connections: connectionRepository,
  webhookEvents,
  liveEvents,
  majorBreakAttention: NeedsYouMajorBreakAttention.on({ database, liveEvents }),
  guestTokens: vaults.githubGuests,
  ownedGithub: (): OwnedConnections | undefined =>
    connections.owned.get('github'),
  reviewBotLogin: config.reviewBotLogin,
});
const objectiveRecords = new DrizzleObjectiveRecordReader({ database });
const objectiveOverlays = new DrizzleObjectiveOverlayRepository({ database });
const objectives = new ObjectivesModule({
  ...workspaces.guards(),
  reader: objectiveRecords,
  writer: new DrizzleObjectiveRecordWriter({ database }),
  overlays: objectiveOverlays,
  ...ObjectivesModule.storedIn({ database, config }),
  ...ObjectivesModule.trackedBy({ database, integrations, vaults }),
  liveEvents,
});
for (const handler of objectives.webhookHandlers) {
  webhookEvents.register(handler);
}
const connections = new ConnectionsModule({
  registry: integrations.registry,
  ...workspaces.guards(),
  connections: connectionRepository,
  linkedAccounts,
  installRequests: new DrizzleInstallRequestRepository({ database }),
  deliveries: new DrizzleWebhookDeliveryRepository({ database }),
  webhookEvents,
  secret: config.authSecret,
  ...vaults.forConnections(),
  ...new StoredFollows({ database }).listenedBy([objectives]),
  unlinkedRuns: () => tasks.credentialRevocations,
  baseUrl: config.authBaseUrl,
  webOrigin: config.webOrigin,
  listeners: [githubFeed, objectives],
});
const ownerTimeZone = new DrizzleOwnerTimeZoneReader({ database });
const workspaceTimeZones = SettingsWorkspaceTimeZoneReader.on(workspaces);
const limits = { workspaceTimeZones, workspaceSettings: workspaces.settings() };
const signedIn = { database, auth, ...workspaces.guards(), ...limits };
const summaries = SummariesModule.on({
  ...signedIn,
  config,
  sessions: agentSessions,
  principals: servicePrincipals,
  liveEvents,
});
const sessionQuestions = StoredSessionQuestions.on({ database, liveEvents });
const sessionStarters = new DrizzleSessionStarters({ database });
const agents = new AgentsModule({
  authentication: auth.agentAuthentication,
  ...workspaces.guards(),
  heartbeatRepository: new DrizzleAgentHeartbeatRepository({ database }),
  sessionRepository: agentSessions,
  usageRepository: new DrizzleAgentSessionUsageRepository({ database }),
  needsYouRepository: new DrizzleNeedsYouItemRepository({
    database,
    thumbnailOrigin: config.artifactStorage?.origin ?? null,
  }),
  liveEvents,
  principals: servicePrincipals,
  summaries: summaries.requests,
  sessionQuestions,
  starters: sessionStarters,
});
const benches = new BenchesModule({
  authentication: auth.agentAuthentication,
  ...workspaces.guards(),
  liveEvents,
  ...DrizzleBenchRepositories.on(database),
  principals: servicePrincipals,
  sessionRepository: agentSessions,
});
const briefings = new DrizzleBriefingRepository({ database });
const limits = { workspaceSettings: workspaces.settings(), workspaceTimeZones };
const briefing = new BriefingModule({
  briefings,
  ...limits,
  workflows: new DbosBriefingWorkflows({
    briefings,
    ...limits,
    people: new DrizzlePersonTimeZoneReader({ database }),
    snapshot: new SourcedBriefingSnapshot({
      objectives: objectiveRecords,
      overlays: objectiveOverlays,
      github: githubRecords,
      sessions: agentSessions,
      principals: servicePrincipals,
      linkedAccounts,
    }),
    workspaces: workspaces.workspaces,
    liveEvents,
    generation:
      config.briefing === null
        ? null
        : {
            settings: config.briefing,
            writer: OpenAiBriefingWriter.fromSettings(config.briefing),
          },
  }),
  ...workspaces.guards(),
  configured: config.briefing !== null,
});

const push = PushModule.on({
  ...signedIn,
  liveEvents,
  webOrigin: config.webOrigin,
  webPush: config.webPush,
  apns: config.apns,
});

const artifacts = ArtifactsModule.on({
  ...signedIn,
  settings: config.artifactStorage,
  liveEvents,
});
const memory = MemoryModule.on({ ...signedIn, liveEvents });

const questions = QuestionsModule.on({
  ...signedIn,
  liveEvents,
  artifacts,
  webOrigin: config.webOrigin,
  memory,
  starters: sessionStarters,
});
const renderer = RendererModule.on({
  auth,
  artifacts,
  verdicts: questions.artifactVerdicts,
});

const mentions = MentionsModule.on({
  ...signedIn,
  integrations,
  vaults,
  connections: connectionRepository,
  webhookEvents,
  attention: NeedsYouMentionAttention.on({ database, liveEvents }),
  settings: config.mentions,
});

const reviewPicks = ReviewPicksModule.on({
  ...signedIn,
  config,
  liveEvents,
  feed: githubFeed,
});

const agentProfiles = AgentProfilesModule.on({
  ...signedIn,
  liveEvents,
  servicePrincipals,
  ciphers: new AgentSecretCiphers({ secrets: config }),
  minting: integrations.githubAppMinting,
  revokedRuns: () => tasks.credentialRevocations,
});

const tasks = TasksModule.on({
  ...signedIn,
  membershipChanges: workspaces.membershipChanges,
  liveEvents,
  sessionQuestions,
  store: artifacts.store,
  agents: agentProfiles.lookup,
  ...agentProfiles.taskRunServices,
  ownedGithub: () => connections.owned.get('github'),
});
const modules = new MissionControlModules({
  config,
  database,
  workflows,
  strandedWorkflows,
  liveEvents,
  servicePrincipals,
  connectionRepository,
  auth,
  workspaces,
  agents,
  agentProfiles,
  benches,
  connections,
  githubFeed,
  objectives,
  briefing,
  push,
  artifacts,
  summaries,
  mentions,
  reviewPicks,
  questions,
  renderer,
  memory,
  tasks,
});
const platform = new PlatformModule({
  config,
  database,
  workflows,
  httpModules: modules.httpModules,
  workflowModules: modules.workflowModules,
  carriesNativeCredential: (authorization) =>
    deviceBearerPattern.test(authorization),
});

platform.stopOnSignals(['SIGINT', 'SIGTERM']);

await platform.start();
