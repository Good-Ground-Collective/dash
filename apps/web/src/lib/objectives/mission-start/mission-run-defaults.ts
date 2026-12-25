import type { AgentProfile } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
import type { ClaudeToken } from '#lib/api/claude-tokens/claude-token-contracts.ts';
import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';

const usualTicketsInFlight = 3;

/** How long a rejection that names no reset is held, as Mission Control holds it at claim. */
const unnamedResetAfterMs = 5 * 60 * 60 * 1000;

/** A token lent to the agent that is not broken, as Run settings lists it. */
export interface LentTokenOption {
  id: string;
  label: string;
  pinned: boolean;
}

/** The settings an agent's mission starts with, before the person changes any. */
export class MissionRunDefaults {
  /** The agent's default bench, else the person's, else none. */
  static benchId(props: {
    agent: AgentProfile;
    benches: TaskBenchChoices | null;
  }): string {
    const listed = new Set(
      props.benches?.benches.map(({ benchId }) => benchId),
    );
    const preferred = [
      props.agent.benches.find(({ isDefault }) => isDefault)?.benchId,
      props.benches?.defaultBenchId,
    ];
    return preferred.find((id) => id != null && listed.has(id)) ?? '';
  }

  /**
   * Three tickets, or as many as the bench has room for: a mission takes one slot more than the
   * tickets it works at once. Never fewer than one.
   */
  static ticketsInFlight(props: {
    benchId: string;
    benches: TaskBenchChoices | null;
  }): number {
    const slots = props.benches?.benches.find(
      ({ benchId }) => benchId === props.benchId,
    )?.slots;
    if (slots === undefined) return usualTicketsInFlight;
    const room = slots.capacity - slots.used - 1;
    return Math.max(1, Math.min(usualTicketsInFlight, room));
  }

  static lentTokens(props: {
    agentId: string;
    tokens: readonly ClaudeToken[] | null;
  }): LentTokenOption[] {
    return (props.tokens ?? []).flatMap((token) => {
      const loan = token.lentTo.find(
        ({ agentProfileId }) => agentProfileId === props.agentId,
      );
      return loan === undefined || token.broken
        ? []
        : [{ id: token.id, label: token.label, pinned: loan.pinned }];
    });
  }

  /**
   * The token the agent would get at claim: the pinned one unless it is rejected, else the one with
   * most of its five-hour window left, and of equals the one used longest ago, a token never used
   * first. Empty when none is lent.
   */
  static claudeTokenId(props: {
    agentId: string;
    tokens: readonly ClaudeToken[] | null;
    now: Date;
  }): string {
    const lent = MissionRunDefaults.lentTokens(props);

    const ranked = lent
      .map(({ id, pinned }) => {
        const token = props.tokens?.find((candidate) => candidate.id === id);
        const reading = token?.fiveHour;
        const resetsAt = MissionRunDefaults.resetsAt(reading);
        const reset = resetsAt !== null && resetsAt < props.now.getTime();
        const rejected = !reset && reading?.status === 'rejected';
        const used = reset ? 0 : rejected ? 1 : (reading?.utilization ?? 0);
        const lastUse = Date.parse(token?.lastUsedAt ?? '') || 0;
        return { id, pinned, rejected, headroom: 1 - used, lastUse };
      })
      .filter(({ pinned, rejected }) => !(pinned && rejected))
      .toSorted(
        (left, right) =>
          Number(right.pinned) - Number(left.pinned) ||
          right.headroom - left.headroom ||
          left.lastUse - right.lastUse ||
          left.id.localeCompare(right.id),
      );

    return ranked[0]?.id ?? lent[0]?.id ?? '';
  }

  /** The reset the reading names, else, for a rejection, five hours after it was seen. */
  private static resetsAt(
    reading: ClaudeToken['fiveHour'] | undefined,
  ): number | null {
    if (reading?.resetsAt != null) return Date.parse(reading.resetsAt);
    return reading?.status === 'rejected'
      ? Date.parse(reading.observedAt) + unnamedResetAfterMs
      : null;
  }
}
