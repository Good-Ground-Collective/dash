import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import { ReconcileNotRegisteredError } from '#src/github-feed/errors.ts';
import type { GithubReconcile } from '#src/github-feed/services/github-reconcile/github-reconcile.ts';
import type { GuestConnectionReads } from '#src/github-feed/services/github-reconcile-workflows/github-reconcile-workflows.ts';
import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';

export const githubGuestReconcileScheduleName =
  'github-guest-reconcile-every-5-minutes';

const githubGuestReconcileWorkflowsPropsSchema = z.object({
  reconcile: z.custom<Pick<GithubReconcile, 'dueConnectionIds'>>(),
  reads: z.custom<GuestConnectionReads>(),
});

type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

/**
 * Durable reads of every GitHub guest connection, every 5 minutes. Guests have no webhooks, so
 * this is how their work stays current. The schedule enqueues one read per connection due, on
 * the guest queue, which starts reads at a limited rate so many guest tokens never fan out
 * against GitHub at once. A connection whose read is still waiting or running is not enqueued
 * again, and one paused by GitHub's rate limit is skipped inside its read.
 */
export class GithubGuestReconcileWorkflows implements WorkflowModule {
  private readonly reconcile: Pick<GithubReconcile, 'dueConnectionIds'>;
  private readonly reads: GuestConnectionReads;
  private scheduled: ScheduledWorkflow | null = null;

  constructor(props: z.input<typeof githubGuestReconcileWorkflowsPropsSchema>) {
    const parsed = githubGuestReconcileWorkflowsPropsSchema.parse(props);
    this.reconcile = parsed.reconcile;
    this.reads = parsed.reads;
  }

  async activate(): Promise<void> {
    if (this.scheduled === null) {
      throw new ReconcileNotRegisteredError();
    }
    await DBOS.applySchedules([
      {
        scheduleName: githubGuestReconcileScheduleName,
        workflowFn: this.scheduled,
        schedule: '0 */5 * * * *',
      },
    ]);
  }

  registerWorkflows(): void {
    this.scheduled = DBOS.registerWorkflow(
      async () => {
        const connectionIds = await DBOS.runStep(
          () => this.reconcile.dueConnectionIds({ kinds: ['guest'] }),
          { name: 'githubDueGuestConnections' },
        );
        for (const connectionId of connectionIds) {
          await this.reads.syncGuestConnection({ connectionId });
        }
      },
      { name: 'githubGuestReconcileScheduled' },
    );
  }
}
