import { agentHeartbeatStatuses } from '@good-ground-collective/agentic-communication-standards';
import { describe, expect, it } from 'vitest';
import {
  agentSessionSchema,
  agentStatuses,
} from '#lib/agents/agent-session-contracts.ts';
import { SampleAgentSessions } from '#lib/agents/__tests__/support/sample-agent-sessions.ts';

describe('agentStatuses', () => {
  it('lists the statuses the agent heartbeat standard defines', () => {
    expect(agentStatuses).toEqual(agentHeartbeatStatuses);
  });
});

describe('agentSessionSchema hue', () => {
  const unhued = {
    reportedBy: SampleAgentSessions.REPORTED_BY,
    sessionId: 'one',
    reporterName: 'rook',
    benchId: null,
    harness: 'claude-code',
    parent: null,
    subagents: [],
  };

  it('keeps the hue Mission Control sends', () => {
    expect(agentSessionSchema.parse({ ...unhued, hue: 'rose' }).hue).toBe(
      'rose',
    );
  });

  it.each([undefined, 'chartreuse'])('reads %s as neutral', (hue) => {
    expect(agentSessionSchema.parse({ ...unhued, hue }).hue).toBe('neutral');
  });
});
