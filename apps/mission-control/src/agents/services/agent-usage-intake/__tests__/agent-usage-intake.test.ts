import { describe, expect, it } from 'vitest';

import { sessionId } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { ClaudeCodeMetricsFixtures as metrics } from '#src/agents/__tests__/support/claude-code-metrics-fixtures.ts';
import { InMemoryAgentSessionUsage } from '#src/agents/__tests__/support/in-memory-agent-session-usage.ts';
import { otlpMetricsRequestSchema } from '#src/agents/contracts/otlp-metrics-request.ts';
import { PublishingAgentUsageIntake } from '#src/agents/services/agent-usage-intake/agent-usage-intake.ts';
import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

const caller: AgentCaller = {
  principalId: '00000000-0000-4000-8000-0000000000b1',
  workspaceId: '00000000-0000-4000-8000-0000000000b2',
  keyId: 'bench-key',
  scopes: ['telemetry:write'],
  hue: 'blue',
  account: { kind: 'bench', benchId: 'seth-laptop' },
};

describe('PublishingAgentUsageIntake', () => {
  it('records usage in the workspace of the caller', async () => {
    const repository = new InMemoryAgentSessionUsage();
    const intake = new PublishingAgentUsageIntake({
      repository,
      liveEvents: new InProcessLiveEvents(),
    });

    await intake.receive({
      caller,
      request: otlpMetricsRequestSchema.parse(
        JSON.parse(
          metrics.json({
            points: [
              metrics.tokens({ type: 'input', value: 5, start: 0, end: 10 }),
            ],
          }),
        ),
      ),
    });

    expect(repository.workspaceIdsFor({ sessionId })).toEqual([
      caller.workspaceId,
    ]);
  });
});
