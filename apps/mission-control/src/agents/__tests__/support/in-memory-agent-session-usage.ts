import type {
  AgentSessionUsageTotals,
  AgentUsageSample,
} from '#src/agents/contracts/agent-session-usage.ts';
import type { AgentUsageMeasure } from '#src/agents/definitions/agent-usage-measure/agent-usage-measure.ts';
import type { AgentSessionUsageRepository } from '#src/agents/repositories/agent-session-usage/agent-session-usage-repository.ts';
import { AgentSessionUsageTally } from '#src/agents/repositories/agent-session-usage/agent-session-usage-tally.ts';

interface HeldSample extends AgentUsageSample {
  reportedBy: string;
  workspaceId: string;
  updatedAt: Date;
}

interface MeasureGroup {
  reportedBy: string;
  sessionId: string;
  measure: AgentUsageMeasure;
  total: number;
  models: Set<string>;
}

/** Usage in memory, deleting a session only when all its rows are quiet, and replacing an interval's earlier reading only with a later one, as the Drizzle repository does. */
export class InMemoryAgentSessionUsage implements AgentSessionUsageRepository {
  private readonly held = new Map<string, HeldSample>();

  async record(props: {
    reportedBy: string;
    workspaceId: string;
    samples: readonly AgentUsageSample[];
  }): Promise<AgentSessionUsageTotals[]> {
    const changed = new Set<string>();
    for (const sample of props.samples) {
      const key = InMemoryAgentSessionUsage.intervalKey({
        reportedBy: props.reportedBy,
        sample,
      });
      const current = this.held.get(key);
      if (current === undefined || current.timeUnixNano < sample.timeUnixNano) {
        this.held.set(key, {
          ...sample,
          reportedBy: props.reportedBy,
          workspaceId: props.workspaceId,
          updatedAt: new Date(),
        });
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

  /** The workspaces the usage held for a session was recorded in, each named once. */
  workspaceIdsFor(props: { sessionId: string }): string[] {
    const held = [...this.held.values()].filter(
      (sample) => sample.sessionId === props.sessionId,
    );
    return [...new Set(held.map((sample) => sample.workspaceId))];
  }

  async totalsFor(props: {
    sessions: readonly { reportedBy: string; sessionId: string }[];
  }): Promise<AgentSessionUsageTotals[]> {
    const wanted = new Set(
      props.sessions.map((entry) =>
        InMemoryAgentSessionUsage.sessionKey(entry),
      ),
    );
    const groups = new Map<string, MeasureGroup>();
    for (const sample of this.held.values()) {
      if (wanted.has(InMemoryAgentSessionUsage.sessionKey(sample))) {
        InMemoryAgentSessionUsage.foldIntoGroup({ groups, sample });
      }
    }

    return AgentSessionUsageTally.totals(
      [...groups.values()]
        .toSorted(InMemoryAgentSessionUsage.byReporterSessionMeasure)
        .map((group) => ({ ...group, models: [...group.models] })),
    );
  }

  async deleteUpdatedBefore(props: { cutoff: Date }): Promise<number> {
    const latest = new Map<string, number>();
    for (const sample of this.held.values()) {
      const key = InMemoryAgentSessionUsage.sessionKey(sample);
      latest.set(
        key,
        Math.max(latest.get(key) ?? 0, sample.updatedAt.getTime()),
      );
    }

    let deleted = 0;
    for (const [key, sample] of this.held) {
      const changed = latest.get(InMemoryAgentSessionUsage.sessionKey(sample));
      if (changed !== undefined && changed < props.cutoff.getTime()) {
        this.held.delete(key);
        deleted += 1;
      }
    }
    return deleted;
  }

  private static byReporterSessionMeasure(
    a: MeasureGroup,
    b: MeasureGroup,
  ): number {
    return (
      InMemoryAgentSessionUsage.compareBytewise(a.reportedBy, b.reportedBy) ||
      InMemoryAgentSessionUsage.compareBytewise(a.sessionId, b.sessionId) ||
      InMemoryAgentSessionUsage.compareBytewise(a.measure, b.measure)
    );
  }

  private static compareBytewise(a: string, b: string): number {
    return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
  }

  private static sessionKey(props: {
    reportedBy: string;
    sessionId: string;
  }): string {
    return `${props.reportedBy}/${props.sessionId}`;
  }

  private static intervalKey(props: {
    reportedBy: string;
    sample: AgentUsageSample;
  }): string {
    const { sample } = props;
    return [
      InMemoryAgentSessionUsage.sessionKey({
        reportedBy: props.reportedBy,
        sessionId: sample.sessionId,
      }),
      sample.measure,
      sample.model,
      sample.series,
      sample.startTimeUnixNano,
    ].join('/');
  }

  private static foldIntoGroup(props: {
    groups: Map<string, MeasureGroup>;
    sample: HeldSample;
  }): void {
    const { groups, sample } = props;
    const key = `${InMemoryAgentSessionUsage.sessionKey(sample)}/${sample.measure}`;
    const group = groups.get(key) ?? {
      reportedBy: sample.reportedBy,
      sessionId: sample.sessionId,
      measure: sample.measure,
      total: 0,
      models: new Set<string>(),
    };
    group.total += sample.value;
    group.models.add(sample.model);
    groups.set(key, group);
  }
}
