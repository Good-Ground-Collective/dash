import { SettingsWorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import { AgentProfilesModule } from '#src/agent-profiles/module.ts';
import { AgentSecretCiphers } from '#src/connections/services/agent-secret-ciphers/agent-secret-ciphers.ts';
import { AgentsModule } from '#src/agents/module.ts';
import { DrizzleAgentHeartbeatRepository } from '#src/agents/repositories/agent-heartbeats/agent-heartbeat-repository.ts';
import { DrizzleAgentSessionUsageRepository } from '#src/agents/repositories/agent-session-usage/agent-session-usage-repository.ts';
import { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import type { ConnectionsModule } from '#src/connections/module.ts';
import { MissionControlModules } from '#src/mission-control-modules.ts';
import { BenchesModule } from '#src/benches/module.ts';
import { DrizzleBenchRepositories } from '#src/benches/repositories/bench-repositories/drizzle-bench-repositories.ts';
import { BriefingModule } from '#src/briefing/module.ts';
import { DrizzleBriefingRepository } from '#src/briefing/repositories/briefings/briefing-repository.ts';
import { DrizzlePersonTimeZoneReader } from '#src/briefing/repositories/people-time-zones/person-time-zone-reader.ts';
import { SourcedBriefingSnapshot } from '#src/briefing/services/briefing-snapshot/briefing-snapshot.ts';
import { DbosBriefingWorkflows } from '#src/briefing/services/briefing-workflows/briefing-workflows.ts';
import type { GithubFeedModule } from '#src/github-feed/module.ts';
import { AgentReportsModule } from '#src/agent-reports/module.ts';
import { MemoryModule } from '#src/memory/module.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import { DbosStrandedWorkflowRecovery } from '#src/platform/services/workflows/stranded-workflow-recovery.ts';
import { DbosWorkflowRuntime } from '#src/platform/services/workflows/workflow-runtime.ts';
import { ArtifactsModule } from '#src/artifacts/module.ts';
import { QuestionsModule } from '#src/questions/module.ts';
import { RendererModule } from '#src/renderer/module.ts';
import { AttentionHttpModules } from '#src/platform/exposures/http/__tests__/support/attention-http-modules.ts';
import { SummariesModule } from '#src/summaries/module.ts';
import { TasksModule } from '#src/tasks/module.ts';
import {
  MissionControlHttpSources,
  type MissionControlHttpSourcesProps,
} from '#src/platform/exposures/http/__tests__/support/mission-control-http-sources.ts';
import type { AppConfig } from '#src/platform/definitions/config/app-config.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import { OpenAiBriefingWriter } from '#src/briefing/services/briefing-writer/briefing-writer.ts';
import { DrizzleSessionStarters } from '#src/tasks/repositories/session-starters/session-starters.ts';
import type { RevokedCredentialRuns } from '#src/agent-profiles/contracts/revoked-credential-runs.ts';
import { ConnectedHttpModules } from '#src/platform/exposures/http/__tests__/support/connected-http-modules.ts';

/**
 * Every HTTP module `apps/mission-control/src/main.ts` serves, listed by `MissionControlModules`. By
 * default it has an unconnected database, Better Auth over its memory adapter, and a development
 * environment with the code host's App configured, since its webhook route exists only then; a test
 * that serves real requests passes its own. `main.ts` is the composition root, so a module added
 * there is added here.
 */
export class MissionControlHttpModules {
  readonly sources: MissionControlHttpSources;
  readonly config: AppConfig;
  readonly workflows: DbosWorkflowRuntime;
  private readonly composed: MissionControlModules;

  constructor(input: MissionControlHttpSourcesProps = {}) {
    const sources = new MissionControlHttpSources(input);
    this.sources = sources;
    this.config = sources.config;

    const strandedWorkflows = new DbosStrandedWorkflowRecovery();
    this.workflows = new DbosWorkflowRuntime({
      databaseUrl: sources.config.databaseUrl,
      logLevel: sources.config.logLevel,
      recovery: strandedWorkflows,
    });
    this.composed = new MissionControlModules({
      config: sources.config,
      database: sources.database,
      workflows: this.workflows,
      strandedWorkflows,
      liveEvents: sources.liveEvents,
      connectionRepository: sources.connectionRepository,
      auth: sources.auth,
      workspaces: sources.workspaces,
      integrations: sources.integrations,
      ...MissionControlHttpModules.features(sources),
    });
  }

  /** The modules in the order `main.ts` lists them. */
  modules(): readonly HttpModule[] {
    return this.composed.httpModules;
  }

  /** The modules whose workflows `main.ts` registers, in its order. */
  workflowModules(): readonly WorkflowModule[] {
    return this.composed.workflowModules;
  }

  /** The feature modules, wired to each other as `main.ts` wires them. */
  private static features(sources: MissionControlHttpSources) {
    let tasks: TasksModule;
    const revocations = () => tasks.credentialRevocations;
    const connected = new ConnectedHttpModules({
      sources,
      unlinkedRuns: revocations,
    });
    const attention = MissionControlHttpModules.attention(
      sources,
      connected.githubFeed,
    );
    const asked = MissionControlHttpModules.asked(sources);
    const summaries = MissionControlHttpModules.summaries(sources);
    const agentProfiles = MissionControlHttpModules.agentProfiles(
      sources,
      revocations,
    );

    for (const handler of connected.objectives.webhookHandlers) {
      sources.webhookEvents.register(handler);
    }

    tasks = MissionControlHttpModules.tasks(
      sources,
      asked.artifacts,
      agentProfiles,
      connected.connections,
    );
    return {
      githubFeed: connected.githubFeed,
      objectives: connected.objectives,
      connections: connected.connections,
      ...asked,
      summaries,
      agentProfiles,
      agents: MissionControlHttpModules.agents(sources, summaries),
      benches: MissionControlHttpModules.benches(sources),
      briefing: MissionControlHttpModules.briefing(sources),
      push: attention.push,
      mentions: attention.mentions,
      reviewPicks: attention.reviewPicks,
      renderer: RendererModule.on({
        auth: sources.auth,
        artifacts: asked.artifacts,
        verdicts: asked.questions.artifactVerdicts,
      }),
      tasks,
    };
  }

  private static summaries(sources: MissionControlHttpSources) {
    return SummariesModule.on({
      database: sources.database,
      config: sources.config,
      workspaces: sources.workspaces.workspaces,
      workspaceTimeZones: SettingsWorkspaceTimeZoneReader.on(
        sources.workspaces,
      ),
      workspaceSettings: sources.workspaces.settings(),
      identity: sources.auth.identity,
      sessions: sources.agentSessions,
      principals: sources.servicePrincipals,
      liveEvents: sources.liveEvents,
    });
  }

  private static agents(
    sources: MissionControlHttpSources,
    summaries: SummariesModule,
  ) {
    return new AgentsModule({
      authentication: sources.auth.agentAuthentication,
      identity: sources.auth.identity,
      workspaces: sources.workspaces.workspaces,
      heartbeatRepository: new DrizzleAgentHeartbeatRepository({
        database: sources.database,
      }),
      sessionRepository: sources.agentSessions,
      usageRepository: new DrizzleAgentSessionUsageRepository({
        database: sources.database,
      }),
      needsYouRepository: new DrizzleNeedsYouItemRepository({
        database: sources.database,
        thumbnailOrigin: sources.config.artifactStorage?.origin ?? null,
      }),
      liveEvents: sources.liveEvents,
      principals: sources.servicePrincipals,
      summaries: summaries.requests,
      sessionQuestions: sources.sessionQuestions,
      starters: new DrizzleSessionStarters({ database: sources.database }),
    });
  }

  private static benches(sources: MissionControlHttpSources) {
    return new BenchesModule({
      authentication: sources.auth.agentAuthentication,
      identity: sources.auth.identity,
      workspaces: sources.workspaces.workspaces,
      liveEvents: sources.liveEvents,
      ...DrizzleBenchRepositories.on(sources.database),
      principals: sources.servicePrincipals,
      sessionRepository: sources.agentSessions,
    });
  }

  private static briefing(sources: MissionControlHttpSources) {
    const briefings = new DrizzleBriefingRepository({
      database: sources.database,
    });
    const budgeted = {
      workspaceSettings: sources.workspaces.settings(),
      workspaceTimeZones: SettingsWorkspaceTimeZoneReader.on(
        sources.workspaces,
      ),
    };
    return new BriefingModule({
      briefings: briefings,
      ...budgeted,
      workflows: new DbosBriefingWorkflows({
        briefings: briefings,
        ...budgeted,
        people: new DrizzlePersonTimeZoneReader({
          database: sources.database,
        }),
        snapshot: new SourcedBriefingSnapshot({
          objectives: sources.objectiveRecords,
          overlays: sources.objectiveOverlays,
          github: sources.githubRecords,
          sessions: sources.agentSessions,
          principals: sources.servicePrincipals,
          linkedAccounts: sources.linkedAccounts,
        }),
        workspaces: sources.workspaces.workspaces,
        liveEvents: sources.liveEvents,
        generation:
          sources.config.briefing === null
            ? null
            : {
                settings: sources.config.briefing,
                writer: OpenAiBriefingWriter.fromSettings(
                  sources.config.briefing,
                ),
              },
      }),
      identity: sources.auth.identity,
      workspaces: sources.workspaces.workspaces,
      configured: sources.config.briefing !== null,
    });
  }

  private static attention(
    sources: MissionControlHttpSources,
    githubFeed: GithubFeedModule,
  ) {
    return new AttentionHttpModules({
      database: sources.database,
      liveEvents: sources.liveEvents,
      auth: sources.auth,
      config: sources.config,
      integrations: sources.integrations,
      vaults: sources.vaults,
      connections: sources.connectionRepository,
      webhookEvents: sources.webhookEvents,
      githubFeed: githubFeed,
      workspaces: sources.workspaces.workspaces,
      workspaceTimeZones: SettingsWorkspaceTimeZoneReader.on(
        sources.workspaces,
      ),
      workspaceSettings: sources.workspaces.settings(),
    });
  }

  private static asked(sources: MissionControlHttpSources) {
    const artifacts = ArtifactsModule.on({
      database: sources.database,
      settings: sources.config.artifactStorage,
      auth: sources.auth,
      liveEvents: sources.liveEvents,
      workspaces: sources.workspaces.workspaces,
    });
    const shared = {
      database: sources.database,
      auth: sources.auth,
      liveEvents: sources.liveEvents,
      workspaces: sources.workspaces.workspaces,
    };
    const memory = MemoryModule.on(shared);
    const questions = QuestionsModule.on({
      ...shared,
      artifacts: artifacts,
      webOrigin: sources.config.webOrigin,
      memory: memory,
      agentReports: AgentReportsModule.on(shared),
      starters: new DrizzleSessionStarters({ database: sources.database }),
    });
    return { artifacts, memory, questions };
  }

  private static agentProfiles(
    sources: MissionControlHttpSources,
    revokedRuns: () => RevokedCredentialRuns,
  ) {
    return AgentProfilesModule.on({
      revokedRuns,
      database: sources.database,
      auth: sources.auth,
      ...sources.workspaces.guards(),
      liveEvents: sources.liveEvents,
      servicePrincipals: sources.servicePrincipals,
      ciphers: new AgentSecretCiphers({ secrets: sources.config }),
      minting: sources.integrations.githubAppMinting,
    });
  }

  private static tasks(
    sources: MissionControlHttpSources,
    artifacts: ArtifactsModule,
    agentProfiles: AgentProfilesModule,
    connections: ConnectionsModule,
  ) {
    return TasksModule.on({
      database: sources.database,
      auth: sources.auth,
      workspaces: sources.workspaces.workspaces,
      liveEvents: sources.liveEvents,
      membershipChanges: sources.workspaces.membershipChanges,
      sessionQuestions: sources.sessionQuestions,
      store: artifacts.store,
      agents: agentProfiles.lookup,
      tokenSelection: agentProfiles.tokenSelection,
      tokenRunReports: agentProfiles.tokenRunReports,
      runCredentialIssuer: agentProfiles.runCredentialIssuer,
      runClaudeTokens: agentProfiles.runClaudeTokens,
      ownedGithub: () => connections.owned.get('github'),
      jiraAccess: () => null,
    });
  }
}
