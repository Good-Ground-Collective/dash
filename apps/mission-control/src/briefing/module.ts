import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import { BriefingRoutes } from '#src/briefing/exposures/briefing-routes/briefing-routes.ts';
import type { BriefingRepository } from '#src/briefing/repositories/briefings/briefing-repository.ts';
import type { BriefingWorkflows } from '#src/briefing/services/briefing-workflows/briefing-workflows.ts';
import { DbosBriefingRetention } from '#src/briefing/services/briefing-retention/briefing-retention.ts';
import { WorkspaceBriefingBudget } from '#src/briefing/services/briefing-budget/briefing-budget.ts';
import type { HttpModule } from '#src/platform/contracts/http-module.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import type { WorkspaceTimeZoneReader } from '#src/spend/services/workspace-time-zones/workspace-time-zone-reader.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import type { WorkspaceSettings } from '#src/workspaces/services/workspace-settings/workspace-settings.ts';

const briefingModulePropsSchema = z.object({
  briefings: z.custom<BriefingRepository>(),
  workspaceSettings: z.custom<Pick<WorkspaceSettings, 'effective'>>(),
  workspaceTimeZones: z.custom<WorkspaceTimeZoneReader>(),
  workflows: z.custom<BriefingWorkflows>(),
  identity: z.custom<Pick<Identity, 'session'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership' | 'ids'>>(),
  configured: z
    .boolean()
    .describe('False while there is no OpenAI key, so nothing can be written.'),
});

/**
 * The AI briefing: its scheduled and on-demand runs, every run kept for 30 days, the daily
 * clean-up of older runs, `GET /briefings` and `POST /briefing/regenerate`. Old runs expire
 * whether or not OpenAI is configured.
 */
export class BriefingModule implements HttpModule, WorkflowModule {
  readonly plugin: FastifyPluginAsyncZod;
  private readonly retention: DbosBriefingRetention;
  private readonly workflows: BriefingWorkflows;

  constructor(input: z.input<typeof briefingModulePropsSchema>) {
    const props = briefingModulePropsSchema.parse(input);
    this.workflows = props.workflows;
    this.retention = new DbosBriefingRetention(props);
    const routes = new BriefingRoutes({
      briefings: props.briefings,
      budget: new WorkspaceBriefingBudget(props),
      workflows: props.workflows,
      configured: props.configured,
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
}
