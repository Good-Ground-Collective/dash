import type {
  AgentProfileBenchAssignment,
  AssignedBench,
} from '#lib/api/agent-profiles/agent-profile-contracts.ts';

/** How an agent's benches change. An agent with any bench always has a default among them. */
export class AgentProfileBenchEdits {
  /** Adds or removes a bench. The first bench assigned becomes the default, and removing the default passes it to the first bench left. */
  static assign(props: {
    current: readonly AssignedBench[];
    benchId: string;
    assigned: boolean;
  }): AgentProfileBenchAssignment {
    const others = props.current
      .map(({ benchId }) => benchId)
      .filter((benchId) => benchId !== props.benchId);
    const benchIds = props.assigned ? [...others, props.benchId] : others;

    const currentDefault = props.current.find(
      ({ isDefault }) => isDefault,
    )?.benchId;
    const kept = benchIds.find((benchId) => benchId === currentDefault);

    return AgentProfileBenchEdits.assignment({
      benchIds,
      defaultBenchId: kept ?? benchIds[0] ?? null,
    });
  }

  /** Makes a bench the default, assigning it if it isn't yet. */
  static makeDefault(props: {
    current: readonly AssignedBench[];
    benchId: string;
  }): AgentProfileBenchAssignment {
    const benchIds = props.current.map(({ benchId }) => benchId);
    return AgentProfileBenchEdits.assignment({
      benchIds: benchIds.includes(props.benchId)
        ? benchIds
        : [...benchIds, props.benchId],
      defaultBenchId: props.benchId,
    });
  }

  private static assignment(props: {
    benchIds: readonly string[];
    defaultBenchId: string | null;
  }): AgentProfileBenchAssignment {
    return {
      benches: props.benchIds.map((benchId) => ({ benchId })),
      defaultBenchId: props.defaultBenchId,
    };
  }
}
