import { DBOS } from '@dbos-inc/dbos-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LiveAgentProfileUpdates } from '#src/agent-profiles/services/agent-profile-updates/agent-profile-updates.ts';

const workspaceId = '00000000-0000-4000-8000-000000000001';
const agentProfileId = '00000000-0000-4000-8000-000000000002';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('LiveAgentProfileUpdates', () => {
  it('does not fail the write when the publish throws', () => {
    const publish = vi.fn().mockThrow(new Error('down'));
    const logger = DBOS.logger;
    vi.spyOn(DBOS, 'logger', 'get').mockReturnValue(logger);
    const warn = vi.spyOn(logger, 'warn');
    const updates = new LiveAgentProfileUpdates({
      liveEvents: { publish, subscribe: () => () => undefined },
    });

    expect(() =>
      updates.announce({ workspaceId, agentProfileId }),
    ).not.toThrow();
    expect(publish).toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(agentProfileId));
  });
});
