import type { AgentSession } from '#lib/agents/agent-session-contracts.ts';
import { AgentSessionActivity } from '#lib/agents/agent-session-activity.ts';
import { BenchOverviewView } from '#lib/benches/bench-overview-view.ts';
import type { BenchOverview } from '#lib/benches/bench-overview.ts';
import type { BenchPresenceKind } from '#lib/benches/bench-presence.ts';

/** One bench as Home's Benches card lists it. */
export interface BenchesNowRow {
  benchId: string;
  name: string;
  presence: BenchPresenceKind;
  /** Words for how busy the bench is, such as “40%”. `null` while it has no recent sample. */
  cpu: string | null;
  memory: string | null;
  disk: string | null;
  /** Sessions on the bench that haven't ended. */
  agents: number;
}

const presenceOrder = {
  online: 0,
  offline: 1,
  never: 2,
} satisfies Record<BenchPresenceKind, number>;

/** Home's list of benches: each one's status, how busy it is and how many agents are running on it. Benches that are up come first, since the others are the ones to look at. */
export class BenchesNow {
  static of(props: {
    benches: readonly BenchOverview[];
    sessions: readonly AgentSession[];
    now: Date;
  }): BenchesNowRow[] {
    const running = Map.groupBy(
      props.sessions.filter(
        (session) => !AgentSessionActivity.hasEnded(session),
      ),
      (session) => session.benchId,
    );
    return props.benches
      .map((overview) => {
        const view = new BenchOverviewView({ overview, now: props.now });
        return {
          benchId: overview.state.benchId,
          name: overview.state.name,
          presence: view.presence,
          cpu: view.cpu?.label ?? null,
          memory: view.memory?.label ?? null,
          disk: view.disk?.label ?? null,
          agents: running.get(overview.state.benchId)?.length ?? 0,
        };
      })
      .toSorted(
        (left, right) =>
          presenceOrder[left.presence] - presenceOrder[right.presence] ||
          left.name.localeCompare(right.name) ||
          left.benchId.localeCompare(right.benchId),
      );
  }

  /** “No agents”, “1 agent” or “3 agents”. */
  static agentsLabel(count: number): string {
    if (count === 0) return 'No agents';
    return count === 1 ? '1 agent' : `${count} agents`;
  }
}
