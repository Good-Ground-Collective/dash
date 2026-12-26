import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import { AgentHeartbeatsRoutes } from '#src/agents/exposures/agent-heartbeats/agent-heartbeats-routes.ts';
import { OtlpMetricsRoutes } from '#src/agents/exposures/otlp-metrics/otlp-metrics-routes.ts';
import { NeedsYouRoutes } from '#src/agents/exposures/needs-you/needs-you-routes.ts';
import { AgentSessionsRoutes } from '#src/agents/exposures/agent-sessions/agent-sessions-routes.ts';
import type { AgentHeartbeatRepository } from '#src/agents/repositories/agent-heartbeats/agent-heartbeat-repository.ts';
import type { AgentSessionUsageRepository } from '#src/agents/repositories/agent-session-usage/agent-session-usage-repository.ts';
import type { AgentSessionRepository } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';
import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import { AgentHeartbeatRetentionWorkflows } from '#src/agents/services/agent-heartbeat-retention-workflows/agent-heartbeat-retention-workflows.ts';
import { AgentSessionUsageRetentionWorkflows } from '#src/agents/services/agent-session-usage-retention-workflows/agent-session-usage-retention-workflows.ts';
import { PublishingAgentSessionWatchdog } from '#src/agents/services/agent-session-watchdog/agent-session-watchdog.ts';
import { AgentSessionWatchdogWorkflows } from '#src/agents/services/agent-session-watchdog-workflows/agent-session-watchdog-workflows.ts';
import {
  type AgentHeartbeats,
  CallerCheckedAgentHeartbeats,
} from '#src/agents/services/agent-heartbeats/agent-heartbeats.ts';
import type { SessionQuestions } from '#src/agents/services/session-questions/session-questions.ts';
import type { SessionSummaryRequests } from '#src/agents/services/session-summary-requests/session-summary-requests.ts';
import { PublishingAgentUsageIntake } from '#src/agents/services/agent-usage-intake/agent-usage-intake.ts';
import { RulesNeedsYouTriage } from '#src/agents/services/needs-you-triage/needs-you-triage.ts';
import type { AgentAuthentication } from '#src/auth/exposures/api-key-authentication/api-key-authentication.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { SessionStarters } from '#src/questions/repositories/session-starters/session-starters.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const agentsModulePropsSchema = z.object({
  authentication: z.custom<AgentAuthentication>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
  heartbeatRepository: z.custom<AgentHeartbeatRepository>(),
  sessionRepository: z.custom<AgentSessionRepository>(),
  usageRepository: z.custom<AgentSessionUsageRepository>(),
  needsYouRepository: z.custom<NeedsYouItemRepository>(),
  liveEvents: z.custom<LiveEvents>(),
  principals: z.custom<Pick<ServicePrincipalRepository, 'find'>>(),
  summaries: z.custom<SessionSummaryRequests>(),
  sessionQuestions: z.custom<SessionQuestions>(),
  starters: z.custom<SessionStarters>(),
});

/**
 * Agent sessions: `agent.heartbeat` messages that agents send with service account keys, the
 * current state of each session and subagent they keep, and `GET /api/agents/sessions` for
 * signed-in people in their active workspace. Heartbeats that need input open Needs you items, served at `GET /api/needs-you`, where a lost agent's item can be dismissed.
 * Raw heartbeats are kept for 30 days. Token and cost usage from OTLP metrics posted to
 * `/api/agents/otlp/v1/metrics` is totalled per session and returned with `GET /api/agents/sessions`,
 * and is kept for 30 days after it last changes. A working or waiting agent that goes quiet is marked stale, then lost.
 */
export class AgentsModule implements HttpModule, WorkflowModule {
  readonly plugin: FastifyPluginAsyncZod;
  readonly heartbeats: AgentHeartbeats;
  private readonly retention: AgentHeartbeatRetentionWorkflows;
  private readonly usageRetention: AgentSessionUsageRetentionWorkflows;
  private readonly watchdog: AgentSessionWatchdogWorkflows;

  constructor(input: z.input<typeof agentsModulePropsSchema>) {
    const props = agentsModulePropsSchema.parse(input);
    const triage = new RulesNeedsYouTriage({
      repository: props.needsYouRepository,
      liveEvents: props.liveEvents,
      principals: props.principals,
      questions: props.sessionQuestions,
    });
    this.heartbeats = new CallerCheckedAgentHeartbeats({
      repository: props.heartbeatRepository,
      liveEvents: props.liveEvents,
      triage,
      summaries: props.summaries,
    });
    this.retention = new AgentHeartbeatRetentionWorkflows({
      repository: props.heartbeatRepository,
    });
    this.usageRetention = new AgentSessionUsageRetentionWorkflows({
      repository: props.usageRepository,
    });
    this.watchdog = new AgentSessionWatchdogWorkflows({
      watchdog: new PublishingAgentSessionWatchdog({
        repository: props.sessionRepository,
        liveEvents: props.liveEvents,
        triage,
      }),
    });

    const heartbeatRoutes = new AgentHeartbeatsRoutes({
      authentication: props.authentication,
      heartbeats: this.heartbeats,
    });
    const otlpRoutes = new OtlpMetricsRoutes({
      authentication: props.authentication,
      usage: new PublishingAgentUsageIntake({
        repository: props.usageRepository,
        liveEvents: props.liveEvents,
      }),
    });
    const sessionRoutes = new AgentSessionsRoutes({
      sessions: props.sessionRepository,
      usage: props.usageRepository,
      identity: props.identity,
      workspaces: props.workspaces,
    });
    const needsYouRoutes = new NeedsYouRoutes({
      items: props.needsYouRepository,
      principals: props.principals,
      liveEvents: props.liveEvents,
      identity: props.identity,
      workspaces: props.workspaces,
      starters: props.starters,
    });
    this.plugin = async (app) => {
      heartbeatRoutes.register(app);
      otlpRoutes.register(app);
      sessionRoutes.register(app);
      needsYouRoutes.register(app);
    };
  }

  async activate(): Promise<void> {
    await this.retention.activate();
    await this.usageRetention.activate();
    await this.watchdog.activate();
  }

  registerWorkflows(): void {
    this.retention.registerWorkflows();
    this.usageRetention.registerWorkflows();
    this.watchdog.registerWorkflows();
  }
}
