import type {
  AgentSessionUsage,
  AgentSessionUsageTotals,
} from '#src/agents/contracts/agent-session-usage.ts';
import type { AgentUsageMeasure } from '#src/agents/definitions/agent-usage-measure/agent-usage-measure.ts';

/** A session's summed figure for one measure, with the models that contributed to it. */
export interface AgentUsageMeasureTotal {
  reportedBy: string;
  sessionId: string;
  measure: AgentUsageMeasure;
  total: number;
  models: readonly string[];
}

/** Folds per-measure totals into one `AgentSessionUsageTotals` per session. */
export class AgentSessionUsageTally {
  static totals(
    measureTotals: readonly AgentUsageMeasureTotal[],
  ): AgentSessionUsageTotals[] {
    const sessions = new Map<string, AgentSessionUsageTotals>();
    for (const entry of measureTotals) {
      const key = `${entry.reportedBy}/${entry.sessionId}`;
      const session = sessions.get(key) ?? {
        reportedBy: entry.reportedBy,
        sessionId: entry.sessionId,
        usage: AgentSessionUsageTally.empty(),
      };
      session.usage = AgentSessionUsageTally.add(session.usage, entry);
      sessions.set(key, session);
    }
    return [...sessions.values()];
  }

  private static empty(): AgentSessionUsage {
    return {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      costUsd: 0,
      models: [],
    };
  }

  private static add(
    usage: AgentSessionUsage,
    entry: AgentUsageMeasureTotal,
  ): AgentSessionUsage {
    const models = [
      ...new Set([...usage.models, ...entry.models.filter((m) => m !== '')]),
    ].toSorted();
    if (entry.measure === 'input_tokens') {
      return { ...usage, models, inputTokens: entry.total };
    }
    if (entry.measure === 'output_tokens') {
      return { ...usage, models, outputTokens: entry.total };
    }
    if (entry.measure === 'cache_read_tokens') {
      return { ...usage, models, cacheReadTokens: entry.total };
    }
    if (entry.measure === 'cache_creation_tokens') {
      return { ...usage, models, cacheCreationTokens: entry.total };
    }
    return { ...usage, models, costUsd: entry.total };
  }
}
