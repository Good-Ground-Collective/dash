import type {
  AgentSessionUsageTotals,
  AgentUsageSample,
} from '#src/agents/contracts/agent-session-usage.ts';
import type { AgentUsageMeasure } from '#src/agents/definitions/agent-usage-measure/agent-usage-measure.ts';
import type { AgentSessionUsageRepository } from '#src/agents/repositories/agent-session-usage/agent-session-usage-repository.ts';
import { AgentSessionUsageRows } from '#src/agents/repositories/agent-session-usage/agent-session-usage-rows.ts';

interface HeldSample extends AgentUsageSample {
  reportedBy: string;
}

/** Usage in memory, replacing an interval's earlier reading only with a later one, as the Drizzle repository does. */
export class InMemoryAgentSessionUsage implements AgentSessionUsageRepository {
  private readonly held = new Map<string, HeldSample>();

  async record(props: {
    reportedBy: string;
    samples: readonly AgentUsageSample[];
  }): Promise<AgentSessionUsageTotals[]> {
    const changed = new Set<string>();
    for (const sample of props.samples) {
      const key = [
        props.reportedBy,
        sample.sessionId,
        sample.measure,
        sample.model,
        sample.series,
        sample.startTimeUnixNano,
      ].join('/');
      const current = this.held.get(key);
      if (current === undefined || current.timeUnixNano < sample.timeUnixNano) {
        this.held.set(key, { ...sample, reportedBy: props.reportedBy });
        changed.add(sample.sessionId);
      }
    }
    return this.totalsFor({
      sessions: [...changed].map((sessionId) => ({
        reportedBy: props.reportedBy,
        sessionId,
      })),
    });
  }

  async totalsFor(props: {
    sessions: readonly { reportedBy: string; sessionId: string }[];
  }): Promise<AgentSessionUsageTotals[]> {
    const wanted = new Set(
      props.sessions.map((entry) => `${entry.reportedBy}/${entry.sessionId}`),
    );
    const groups = new Map<
      string,
      {
        reportedBy: string;
        sessionId: string;
        measure: AgentUsageMeasure;
        total: number;
        models: Set<string>;
      }
    >();
    for (const sample of this.held.values()) {
      const session = `${sample.reportedBy}/${sample.sessionId}`;
      if (wanted.has(session)) {
        const group = groups.get(`${session}/${sample.measure}`) ?? {
          reportedBy: sample.reportedBy,
          sessionId: sample.sessionId,
          measure: sample.measure,
          total: 0,
          models: new Set<string>(),
        };
        group.total += sample.value;
        group.models.add(sample.model);
        groups.set(`${session}/${sample.measure}`, group);
      }
    }
    return AgentSessionUsageRows.totals(
      [...groups.values()].map((group) => ({
        ...group,
        models: [...group.models],
      })),
    );
  }
}
