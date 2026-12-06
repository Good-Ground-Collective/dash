import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { WorkflowModule } from '#src/platform/contracts/workflow-module.ts';
import { RenderWorkflowsNotRegisteredError } from '#src/renderer/errors.ts';
import type { ArtifactRenderJobs } from '#src/renderer/services/artifact-render-jobs/artifact-render-jobs.ts';

export const artifactRenderSweepScheduleName =
  'artifact-render-sweep-every-minute';

const artifactRenderWorkflowsPropsSchema = z.object({
  jobs: z.custom<Pick<ArtifactRenderJobs, 'sweep'>>(),
});

type ScheduledWorkflow = (firedAt: Date) => Promise<void>;

/** Every minute, has the render queue give up on renders that were claimed three times and never answered or that no renderer claimed in time, and tell again the verdicts that did not arrive, so a version never waits on a renderer that is gone. */
export class DbosArtifactRenderWorkflows implements WorkflowModule {
  private readonly jobs: Pick<ArtifactRenderJobs, 'sweep'>;
  private scheduled: ScheduledWorkflow | null = null;

  constructor(props: z.input<typeof artifactRenderWorkflowsPropsSchema>) {
    this.jobs = artifactRenderWorkflowsPropsSchema.parse(props).jobs;
  }

  async activate(): Promise<void> {
    if (this.scheduled === null) {
      throw new RenderWorkflowsNotRegisteredError();
    }
    await DBOS.applySchedules([
      {
        scheduleName: artifactRenderSweepScheduleName,
        workflowFn: this.scheduled,
        schedule: '0 * * * * *',
      },
    ]);
  }

  registerWorkflows(): void {
    this.scheduled = DBOS.registerWorkflow(
      async (firedAt: Date) => {
        const failed = await DBOS.runStep(
          () => this.jobs.sweep({ now: firedAt }),
          { name: 'artifactRenderGiveUp' },
        );
        if (failed > 0) {
          DBOS.logger.info(`Gave up on ${failed} artifact renders`);
        }
      },
      { name: 'artifactRenderSweep' },
    );
  }
}
