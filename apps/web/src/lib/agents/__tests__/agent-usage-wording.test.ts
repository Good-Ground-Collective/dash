import { describe, expect, it } from 'vitest';
import { SampleAgentSessions } from '#lib/agents/__tests__/support/sample-agent-sessions.ts';
import { AgentUsageWording } from '#lib/agents/agent-usage-wording.ts';

describe('AgentUsageWording', () => {
  it('shortens token counts', () => {
    expect(
      [0, 950, 1_000, 1_240, 12_400, 2_500_000].map((count) =>
        AgentUsageWording.tokens(count),
      ),
    ).toEqual(['0', '950', '1k', '1.2k', '12.4k', '2.5M']);
  });

  it('moves to the larger unit when rounding reaches it', () => {
    expect(
      [999, 999.5, 999_499, 999_950, 999_999].map((count) =>
        AgentUsageWording.tokens(count),
      ),
    ).toEqual(['999', '1k', '999.5k', '1M', '1M']);
  });

  it('says a cost in dollars and anything under a cent as such', () => {
    expect(AgentUsageWording.cost(0.42)).toBe('$0.42');
    expect(AgentUsageWording.cost(0.004)).toBe('<$0.01');
    expect(AgentUsageWording.cost(0)).toBe('$0.00');
  });

  it('writes the row line with cache reads and writes together', () => {
    expect(AgentUsageWording.line(SampleAgentSessions.usage())).toBe(
      '1.2k in · 340 out · 5.1k cache · $0.42',
    );
  });
});
