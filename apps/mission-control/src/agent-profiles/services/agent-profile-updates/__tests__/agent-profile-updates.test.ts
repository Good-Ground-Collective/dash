import { describe, expect, it } from 'vitest';

import { LiveAgentProfileUpdates } from '#src/agent-profiles/services/agent-profile-updates/agent-profile-updates.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

describe('LiveAgentProfileUpdates', () => {
  it('does not fail the write when the publish throws', () => {
    const liveEvents = new InProcessLiveEvents();
    const updates = new LiveAgentProfileUpdates({ liveEvents });

    expect(() =>
      updates.announce({ userId: 'not-a-uuid', agentProfileId: 'nor-this' }),
    ).not.toThrow();
  });
});
