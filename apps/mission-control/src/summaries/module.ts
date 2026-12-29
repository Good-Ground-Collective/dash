import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { SessionSummaryRequests } from '#src/agents/services/session-summary-requests/session-summary-requests.ts';
import type { ServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';
import type { OwnerTimeZoneReader } from '#src/spend/repositories/owner-time-zones/owner-time-zone-reader.ts';
import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { AgentSessionRepository } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';
import type { SummarySettings } from '#src/platform/definitions/config/summary-environment.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import { SummarySettingsRoutes } from '#src/summaries/exposures/summary-settings-routes/summary-settings-routes.ts';
import {
  DrizzleSummarySettingsRepository,
  type SummarySettingsRepository,
} from '#src/summaries/repositories/summary-settings/summary-settings-repository.ts';
import {
  DrizzleSummarySpendRepository,
  type SummarySpendRepository,
} from '#src/summaries/repositories/summary-spend/summary-spend-repository.ts';
import { OpenAiSessionSummarizer } from '#src/summaries/services/session-summarizer/session-summarizer.ts';
import { DbosSessionSummaryWorkflows } from '#src/summaries/services/session-summary-workflows/session-summary-workflows.ts';
import {
  SpendSummaryBudget,
  type SummaryBudget,
} from '#src/summaries/services/summary-budget/summary-budget.ts';
import type { WorkspaceSettings } from '#src/workspaces/services/workspace-settings/workspace-settings.ts';
import { DbosSummarySpendRetention } from '#src/summaries/services/summary-spend-retention/summary-spend-retention.ts';

const summariesModulePropsSchema = z.object({
  settings: z.custom<SummarySettingsRepository>(),
  spend: z.custom<Pick<SummarySpendRepository, 'deleteSpentBefore'>>(),
  budget: z.custom<SummaryBudget>().nullable(),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'ids' | 'membership'>>(),
  workspaceTimeZones: z.custom<WorkspaceTimeZoneReader>(),
  workflows: z.custom<SessionSummaryRequests & WorkflowModule>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
});

/**
 * One-line summaries of what an agent's session last said: each person's choice to have them,
 * `GET` and `PUT /summaries/settings` with the monthly budget's standing, and the workflows that
 * write them off the heartbeat's path. `requests` is where the agents module hands a finished
 * turn over to be summarised.
 */
export class SummariesModule implements HttpModule, WorkflowModule {
  readonly plugin: FastifyPluginAsyncZod;
  readonly requests: SessionSummaryRequests;
  private readonly workflows: WorkflowModule;
  private readonly retention: DbosSummarySpendRetention;

  constructor(input: z.input<typeof summariesModulePropsSchema>) {
    const props = summariesModulePropsSchema.parse(input);
    this.workflows = props.workflows;
    this.requests = props.workflows;
    this.retention = new DbosSummarySpendRetention({
      spend: props.spend,
      workspaces: props.workspaces,
      workspaceTimeZones: props.workspaceTimeZones,
    });
    const routes = new SummarySettingsRoutes({
      settings: props.settings,
      budget: props.budget,
      ownerTimeZone: props.ownerTimeZone,
      identity: props.identity,
      workspaces: props.workspaces,
    });
    this.plugin = async (app) => {
      routes.register(app);
    };
  }

  async activate(): Promise<void> {
    await this.retention.activate();
    await this.workflows.activate();
  }

  registerWorkflows(): void {
    this.retention.registerWorkflows();
    this.workflows.registerWorkflows();
  }

  /**
   * Wires the module from what the composition root already holds. Without OpenAI settings
   * there is no summarizer or budget, and summaries are never written.
   */
  static on(props: {
    database: Database;
    config: { summaries: SummarySettings | null };
    ownerTimeZone: OwnerTimeZoneReader;
    workspaces: Pick<WorkspaceRepository, 'ids' | 'membership'>;
    workspaceTimeZones: WorkspaceTimeZoneReader;
    workspaceSettings: Pick<WorkspaceSettings, 'effective'>;
    identity: Pick<Identity, 'session'>;
    sessions: AgentSessionRepository;
    principals: Pick<ServicePrincipalRepository, 'find'>;
    liveEvents: LiveEvents;
  }): SummariesModule {
    const { database, ownerTimeZone } = props;
    const settings = new DrizzleSummarySettingsRepository({ database });
    const spend = new DrizzleSummarySpendRepository({ database });
    const summarySettings = props.config.summaries;
    const summarizer =
      summarySettings === null
        ? null
        : OpenAiSessionSummarizer.fromSettings(summarySettings);
    const budget =
      summarySettings === null || summarizer === null
        ? null
        : new SpendSummaryBudget({
            spend,
            timeZones: props.workspaceTimeZones,
            workspaceSettings: props.workspaceSettings,
            worstCaseMicroUsd: summarizer.worstCaseCostMicroUsd(),
          });

    return new SummariesModule({
      settings,
      spend,
      budget,
      ownerTimeZone,
      workspaces: props.workspaces,
      workspaceTimeZones: props.workspaceTimeZones,
      identity: props.identity,
      workflows: new DbosSessionSummaryWorkflows({
        sessions: props.sessions,
        principals: props.principals,
        settings,
        spend,
        liveEvents: props.liveEvents,
        generation:
          summarizer === null || budget === null
            ? null
            : { summarizer, budget },
      }),
    });
  }
}
