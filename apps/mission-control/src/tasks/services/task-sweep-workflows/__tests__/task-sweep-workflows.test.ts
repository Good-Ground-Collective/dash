import { describe, expect, it } from 'vitest';

import { TaskWorkflowsNotRegisteredError } from '#src/tasks/errors.ts';
import { DbosTaskSweepWorkflows } from '#src/tasks/services/task-sweep-workflows/task-sweep-workflows.ts';

describe('DbosTaskSweepWorkflows', () => {
  it('refuses to activate before its workflow is registered', async () => {
    const workflows = new DbosTaskSweepWorkflows({
      sweep: { run: async () => 0 },
    });

    await expect(workflows.activate()).rejects.toThrow(
      TaskWorkflowsNotRegisteredError,
    );
  });
});
