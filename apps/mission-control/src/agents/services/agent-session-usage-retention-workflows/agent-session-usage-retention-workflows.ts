import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import { AgentSessionUsageRetentionNotRegisteredError } from '#src/agents/errors.ts';
import type { AgentSessionUsageRepository } from '#src/agents/repositories/agent-session-usage/agent-session-usage-repository.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';

const scheduleName = 'agent-session-usage-retention-daily';
const dayMilliseconds = 24 * 60 * 60 * 1000;

const agentSessionUsageRetentionWorkflowsPropsSchema = z.object({
  repository:
    z.custom<Pick<AgentSessionUsageRepository, 'deleteUpdatedBefore'>>(),
  retentionDays: z.int().positive().default(30),
});

type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

/** Once a day, deletes the usage of each session none of whose rows has changed within the retention window. A session that quiet no longer reports, and its totals leave the session list with it. */
export class AgentSessionUsageRetentionWorkflows implements WorkflowModule {
  private readonly repository: Pick<
    AgentSessionUsageRepository,
    'deleteUpdatedBefore'
  >;
  private readonly retentionDays: number;
  private scheduled: ScheduledWorkflow | null = null;

  constructor(
    props: z.input<typeof agentSessionUsageRetentionWorkflowsPropsSchema>,
  ) {
    const parsed = agentSessionUsageRetentionWorkflowsPropsSchema.parse(props);
    this.repository = parsed.repository;
    this.retentionDays = parsed.retentionDays;
  }

  /** Deletes the usage of each session whose latest change is more than the retention window before `now`, and answers how many rows. */
  async prune(props: { now: Date }): Promise<number> {
    return this.repository.deleteUpdatedBefore({
      cutoff: new Date(
        props.now.getTime() - this.retentionDays * dayMilliseconds,
      ),
    });
  }

  async activate(): Promise<void> {
    if (this.scheduled === null) {
      throw new AgentSessionUsageRetentionNotRegisteredError();
    }
    await DBOS.applySchedules([
      { scheduleName, workflowFn: this.scheduled, schedule: '0 45 3 * * *' },
    ]);
  }

  registerWorkflows(): void {
    this.scheduled = DBOS.registerWorkflow(
      async (firedAt: Date) => {
        const deleted = await DBOS.runStep(() => this.prune({ now: firedAt }), {
          name: 'agentSessionUsageDeleteExpired',
        });
        DBOS.logger.info(
          `Deleted ${deleted} agent session usage rows older than ${this.retentionDays} days`,
        );
      },
      { name: 'agentSessionUsageRetention' },
    );
  }
}
