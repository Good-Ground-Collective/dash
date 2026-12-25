import { describe, expect, it } from 'vitest';

import { TaskWorkflowsNotRegisteredError } from '#src/tasks/errors.ts';
import { DbosMissionDoneSweepWorkflows } from '#src/tasks/missions/services/mission-done-sweep-workflows/mission-done-sweep-workflows.ts';

describe('DbosMissionDoneSweepWorkflows', () => {
  it('refuses to activate before its workflow is registered', async () => {
    const workflows = new DbosMissionDoneSweepWorkflows({
      sweep: { run: async () => 0 },
    });

    await expect(workflows.activate()).rejects.toThrow(
      TaskWorkflowsNotRegisteredError,
    );
  });
});
