import { describe, expect, it } from 'vitest';

import { AgentSessionUsageRetentionNotRegisteredError } from '#src/agents/errors.ts';
import type { AgentSessionUsageRepository } from '#src/agents/repositories/agent-session-usage/agent-session-usage-repository.ts';
import { AgentSessionUsageRetentionWorkflows } from '#src/agents/services/agent-session-usage-retention-workflows/agent-session-usage-retention-workflows.ts';

class RecordedCutoffs implements Pick<
  AgentSessionUsageRepository,
  'deleteUpdatedBefore'
> {
  readonly cutoffs: Date[] = [];

  async deleteUpdatedBefore(props: { cutoff: Date }): Promise<number> {
    this.cutoffs.push(props.cutoff);
    return 4;
  }
}

describe('AgentSessionUsageRetentionWorkflows', () => {
  it('deletes usage last changed more than 30 days before the fire time', async () => {
    const repository = new RecordedCutoffs();
    const firedAt = new Date('2026-11-27T03:45:00Z');

    const deleted = await new AgentSessionUsageRetentionWorkflows({
      repository,
    }).prune({ now: firedAt });

    expect(deleted).toBe(4);
    expect(repository.cutoffs).toEqual([new Date('2026-10-28T03:45:00Z')]);
  });

  it('refuses to activate before its workflow is registered', async () => {
    const workflows = new AgentSessionUsageRetentionWorkflows({
      repository: new RecordedCutoffs(),
    });

    await expect(workflows.activate()).rejects.toThrow(
      AgentSessionUsageRetentionNotRegisteredError,
    );
  });
});
