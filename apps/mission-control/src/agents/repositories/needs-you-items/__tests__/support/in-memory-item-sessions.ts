import type { AgentNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type { InMemoryAgentRecords } from '#src/agents/__tests__/support/in-memory-agent-records.ts';

/** Reads how an item's session looks now from in-memory agent records, as the Drizzle repository joins it. */
export class InMemoryItemSessions {
  static summaryOf(props: {
    records: InMemoryAgentRecords | undefined;
    reportedBy: string;
    sessionId: string;
  }): AgentNeedsYouItem['sessionSummary'] {
    const own = props.records
      ?.sessionStates(props)
      .find((state) => state.agentId === null);
    if (own?.summary === null || own?.summary === undefined) return null;
    return { text: own.summary, shortText: own.shortSummary };
  }

  static whereOf(props: {
    records: InMemoryAgentRecords | undefined;
    reportedBy: string;
    sessionId: string;
  }): AgentNeedsYouItem['where'] {
    const states = props.records?.sessionStates(props) ?? [];
    const own = states.find((state) => state.agentId === null);
    const source =
      own ??
      states.toSorted(
        (a, b) =>
          a.startedAt.localeCompare(b.startedAt) ||
          (a.agentId ?? '').localeCompare(b.agentId ?? ''),
      )[0];

    if (source === undefined) return null;

    return {
      harness: source.harness,
      machine: own?.machine ?? null,
      benchId: source.benchId,
      reporterName: source.reporterName,
      hue: source.hue,
    };
  }
}
