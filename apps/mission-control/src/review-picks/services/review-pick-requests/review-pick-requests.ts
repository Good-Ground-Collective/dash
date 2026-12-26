import { DBOS } from '@dbos-inc/dbos-sdk';
import { z } from 'zod';

import type { ReviewRequestWatch } from '#src/github-feed/services/review-request-watch/review-request-watch.ts';
import type { ReviewPickTriggersRepository } from '#src/review-picks/repositories/review-pick-triggers/review-pick-triggers-repository.ts';
import type { ReviewPickWorkflows } from '#src/review-picks/services/review-pick-workflows/review-pick-workflows.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';

const reviewPickRequestsPropsSchema = z.object({
  triggers: z.custom<ReviewPickTriggersRepository>(),
  workflows: z.custom<Pick<ReviewPickWorkflows, 'first'>>(),
  workspaces: z.custom<Pick<WorkspaceRepository, 'membership'>>(),
});

/**
 * Picks the lines of a pull request the first time a person's review is requested on it in a
 * workspace, and never again for a later request of the same person there; Re-evaluate runs it again. A request heard
 * for someone who is not in the workspace, through a connection they added before they left, is
 * neither recorded nor run, so it still gets a first run if they rejoin. It runs in the
 * workflow that read the connection, where a step may record the request and start the run.
 */
export class ReviewPickRequests implements ReviewRequestWatch {
  private readonly triggers: ReviewPickTriggersRepository;
  private readonly workflows: Pick<ReviewPickWorkflows, 'first'>;
  private readonly workspaces: Pick<WorkspaceRepository, 'membership'>;

  constructor(props: z.input<typeof reviewPickRequestsPropsSchema>) {
    const parsed = reviewPickRequestsPropsSchema.parse(props);
    this.triggers = parsed.triggers;
    this.workflows = parsed.workflows;
    this.workspaces = parsed.workspaces;
  }

  async seen(props: {
    userId: string;
    workspaceId: string;
    pullRequestNodeIds: readonly string[];
  }): Promise<void> {
    const { userId, workspaceId, pullRequestNodeIds: nodeIds } = props;
    const requestedAt = new Date(await DBOS.now());
    const fresh = await DBOS.runStep(
      async () =>
        (await this.workspaces.membership({ userId, workspaceId })) === null
          ? []
          : this.triggers.recordFirst({
              userId,
              workspaceId,
              nodeIds,
              requestedAt,
            }),
      { name: 'reviewPickTriggersRecord' },
    );
    await this.workflows.first({ userId, workspaceId, nodeIds: fresh });
  }
}
