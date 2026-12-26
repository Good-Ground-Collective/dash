import { describe, expect, it } from 'vitest';

import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';
import { ReviewPickWorkflowsNotRegisteredError } from '#src/review-picks/errors.ts';
import { DbosReviewPickWorkflows } from '#src/review-picks/services/review-pick-workflows/review-pick-workflows.ts';
import { DepartableMembers } from '#src/workspaces/__tests__/support/departable-members.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const asAda = {
  userId: '00000000-0000-4000-8000-00000000000a',
  workspaceId: foundingWorkspaceId,
};
const liveEvents = new InProcessLiveEvents();

describe('DbosReviewPickWorkflows before registration', () => {
  it('refuses to activate, start a first run or rerun', async () => {
    const unregistered = new DbosReviewPickWorkflows({
      picking: null,
      liveEvents,
      workspaces: new DepartableMembers(),
    });

    await expect(unregistered.activate()).rejects.toThrow(
      ReviewPickWorkflowsNotRegisteredError,
    );
    await expect(
      unregistered.first({ ...asAda, nodeIds: ['PR_1'] }),
    ).rejects.toThrow(ReviewPickWorkflowsNotRegisteredError);
    await expect(
      unregistered.rerun({ ...asAda, nodeId: 'PR_1', headSha: 'abc123' }),
    ).rejects.toThrow(ReviewPickWorkflowsNotRegisteredError);
  });
});
