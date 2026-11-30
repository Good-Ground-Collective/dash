import type { AgentSessionUsage } from '#lib/agents/agent-session-contracts.ts';

const thresholds = [
  { from: 1_000_000, divisor: 1_000_000, suffix: 'M' },
  { from: 1_000, divisor: 1_000, suffix: 'k' },
] as const;

/** The words the Agents page uses for a session's tokens and cost. */
export class AgentUsageWording {
  /** A token count short enough for a row: `950`, `1.2k`, `3.4M`. */
  static tokens(count: number): string {
    const unit = thresholds.find((candidate) => count >= candidate.from);
    if (unit === undefined) return String(Math.round(count));
    const scaled = Math.round((count / unit.divisor) * 10) / 10;
    return `${scaled}${unit.suffix}`;
  }

  /** US dollars to the cent, with anything under a cent said as such. */
  static cost(usd: number): string {
    if (usd > 0 && usd < 0.01) return '<$0.01';
    return `$${usd.toFixed(2)}`;
  }

  /** Cache reads and writes together, as one figure. */
  static cacheTokens(usage: AgentSessionUsage): number {
    return usage.cacheReadTokens + usage.cacheCreationTokens;
  }

  /** The row's usage line, such as `1.2k in · 340 out · 5.1k cache · $0.42`. */
  static line(usage: AgentSessionUsage): string {
    return [
      `${AgentUsageWording.tokens(usage.inputTokens)} in`,
      `${AgentUsageWording.tokens(usage.outputTokens)} out`,
      `${AgentUsageWording.tokens(AgentUsageWording.cacheTokens(usage))} cache`,
      AgentUsageWording.cost(usage.costUsd),
    ].join(' · ');
  }

  /** The line in full, for a screen reader or a tooltip. */
  static description(usage: AgentSessionUsage): string {
    return `Usage: ${usage.inputTokens} input tokens, ${usage.outputTokens} output tokens, ${AgentUsageWording.cacheTokens(usage)} cache tokens, ${AgentUsageWording.cost(usage.costUsd)}`;
  }
}
