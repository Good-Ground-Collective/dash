import { DBOS } from '@dbos-inc/dbos-sdk';
import { expect, it } from 'vitest';

import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { ReviewPickRuntime } from '#src/review-picks/__tests__/support/review-pick-runtime.ts';
import type { ScriptedReviewPicking } from '#src/review-picks/__tests__/support/scripted-review-picking.ts';
import type { ReviewPickWorkflows } from '#src/review-picks/services/review-pick-workflows/review-pick-workflows.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const asAda = {
  userId: '00000000-0000-4000-8000-00000000000a',
  workspaceId: foundingWorkspaceId,
};
const emptyJudgment = {
  status: 'empty',
  headSha: 'abc123',
  truncated: false,
} as const;

/** What the workflows under test were built over. */
export interface ReviewPickReplayRig {
  picking: ScriptedReviewPicking;
  workflows: ReviewPickWorkflows;
  heard: readonly LiveEvent[];
}

/** Runs whose settling is replayed, which must not call the model again. */
export class ReviewPickReplayCases {
  static define(rig: ReviewPickReplayRig): void {
    const { picking, workflows, heard } = rig;

    it('does not judge again when settling is replayed, and settles with the moment it judged at', async () => {
      picking.answer(emptyJudgment);
      await workflows.first({ ...asAda, nodeIds: ['PR_settle'] });
      await ReviewPickRuntime.settled('PR_settle');
      const [first] = await ReviewPickRuntime.runsOf('PR_settle');
      const steps = await DBOS.listWorkflowSteps(first?.workflowID ?? '');
      const settling = steps?.find(({ name }) => name === 'reviewPicksSettle');

      const fork = await DBOS.forkWorkflow(
        first?.workflowID ?? '',
        settling?.functionID ?? 0,
        { queueName: 'review-picks' },
      );
      await fork.getResult();

      expect(picking.judgedOf('PR_settle')).toHaveLength(1);
      const settled = picking.settled.filter(
        ({ nodeId }) => nodeId === 'PR_settle',
      );
      expect(settled).toHaveLength(2);
      expect(settled[1]?.now).toEqual(settled[0]?.now);
      expect(settled[0]?.now).toEqual(picking.judgedOf('PR_settle')[0]?.now);
    });

    it('settles again after a failed settle without judging again', async () => {
      picking
        .answer({ status: 'budget_reached' })
        .failSettlingOnce(new Error('Database went away'));

      await workflows.first({ ...asAda, nodeIds: ['PR_retry'] });
      await ReviewPickRuntime.settled('PR_retry');

      expect(picking.judgedOf('PR_retry')).toHaveLength(1);
      expect(
        picking.settled.filter(({ nodeId }) => nodeId === 'PR_retry'),
      ).toHaveLength(2);
      expect(ReviewPickRuntime.eventsOf(heard, 'PR_retry')[0]?.data).toEqual({
        pullRequestNodeId: 'PR_retry',
        outcome: 'budget_reached',
      });
    });
  }
}
