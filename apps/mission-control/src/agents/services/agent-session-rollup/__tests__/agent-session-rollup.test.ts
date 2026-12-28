import { describe, expect, it } from 'vitest';

import { AgentSessionRollup } from '#src/agents/services/agent-session-rollup/agent-session-rollup.ts';
import { StoredAgentSessions } from '#src/briefing/__tests__/support/stored-agent-sessions.ts';

describe('AgentSessionRollup.sessions', () => {
  it('orders sessions updated at the same time by session id, then reporter', () => {
    const states = [
      StoredAgentSessions.state({ reportedBy: 'ada', sessionId: 'second' }),
      StoredAgentSessions.state({ reportedBy: 'grace', sessionId: 'first' }),
      StoredAgentSessions.state({ reportedBy: 'ada', sessionId: 'first' }),
    ];

    for (const given of [states, states.toReversed()]) {
      expect(
        AgentSessionRollup.sessions(given).map(
          ({ reportedBy, sessionId }) => `${sessionId}/${reportedBy}`,
        ),
        'got the rolled-up sessions, wanted them by session id then reporter',
      ).toEqual(['first/ada', 'first/grace', 'second/ada']);
    }
  });
});
