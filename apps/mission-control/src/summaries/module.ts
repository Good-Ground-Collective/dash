import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { SessionSummaryRequests } from '#src/agents/services/session-summary-requests/session-summary-requests.ts';
import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { OwnerTimeZoneReader } from '#src/briefing/repositories/owner-time-zones/owner-time-zone-reader.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import { SummarySettingsRoutes } from '#src/summaries/exposures/summary-settings-routes/summary-settings-routes.ts';
import type { SummarySettingsRepository } from '#src/summaries/repositories/summary-settings/summary-settings-repository.ts';
import type { SummarySpendRepository } from '#src/summaries/repositories/summary-spend/summary-spend-repository.ts';
import type { SummaryBudget } from '#src/summaries/services/summary-budget/summary-budget.ts';
import { DbosSummarySpendRetention } from '#src/summaries/services/summary-spend-retention/summary-spend-retention.ts';

const summariesModulePropsSchema = z.object({
  settings: z.custom<SummarySettingsRepository>(),
  spend: z.custom<Pick<SummarySpendRepository, 'deleteSpentBefore'>>(),
  budget: z.custom<SummaryBudget>().nullable(),
  ownerTimeZone: z.custom<OwnerTimeZoneReader>(),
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
      ownerTimeZone: props.ownerTimeZone,
    });
    const routes = new SummarySettingsRoutes({
      settings: props.settings,
      budget: props.budget,
      ownerTimeZone: props.ownerTimeZone,
      identity: props.identity,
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
}
