import { Error as DbosErrors } from '@dbos-inc/dbos-sdk';
import { describe, expect, it } from 'vitest';

import { WorkflowCancellation } from '#src/platform/services/workflows/workflow-cancellation.ts';

describe('WorkflowCancellation', () => {
  it('recognizes a cancelled workflow, its own or one it awaited', () => {
    expect(
      WorkflowCancellation.is(
        new DbosErrors.DBOSWorkflowCancelledError('run-1'),
      ),
    ).toBe(true);
    expect(
      WorkflowCancellation.is(
        new DbosErrors.DBOSAwaitedWorkflowCancelledError('run-1'),
      ),
    ).toBe(true);
  });

  it('takes any other failure for a failure', () => {
    expect(WorkflowCancellation.is(new Error('GitHub is down'))).toBe(false);
  });
});
