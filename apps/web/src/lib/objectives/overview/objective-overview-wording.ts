import type { AgentTone } from '#lib/agents/agent-wording.ts';
import type { WorkItemStage } from '#lib/api/objectives-contracts.ts';
import type { OverviewEpicState } from '#lib/objectives/overview/objective-overview-types.ts';

const stateLabels = {
  done: 'Done',
  now: 'Now',
  next: 'Next',
  later: 'Later',
  empty: 'Not broken down',
} satisfies Record<OverviewEpicState, string>;

const stateTones = {
  done: 'ok',
  now: 'warn',
  next: 'muted',
  later: 'muted',
  empty: 'muted',
} satisfies Record<OverviewEpicState, AgentTone>;

const stageTones = {
  todo: 'muted',
  doing: 'muted',
  review: 'warn',
  verification: 'ok',
  done: 'ok',
  wont_do: 'muted',
} satisfies Record<WorkItemStage, AgentTone>;

/** The words and tones of the objective's Overview tab. */
export class ObjectiveOverviewWording {
  static stateLabel(state: OverviewEpicState): string {
    return stateLabels[state];
  }

  static stateTone(state: OverviewEpicState): AgentTone {
    return stateTones[state];
  }

  static stageTone(stage: WorkItemStage): AgentTone {
    return stageTones[stage];
  }

  static count(done: number, total: number): string {
    return `${String(done)} of ${String(total)}`;
  }

  static incomplete(props: { epicTitle: string; read: number }): string {
    const { epicTitle, read } = props;
    const tickets = read === 1 ? 'ticket' : 'tickets';
    return `Dash has read ${String(read)} ${tickets} in ${epicTitle}, so this list may be incomplete`;
  }

  static moreName(props: { moreCount: number; epicTitle: string | null }) {
    const { moreCount, epicTitle } = props;
    const tickets = moreCount === 1 ? 'ticket' : 'tickets';
    const epic = epicTitle === null ? '' : ` in ${epicTitle}`;
    return `${String(moreCount)} more ${tickets}${epic}, opens in the tracker`;
  }

  /** “Public launch · Wave 2”, leaving out whichever part the mission doesn't name. */
  static current(props: { epicTitle: string | null; wave: number | null }) {
    const parts = [
      props.epicTitle,
      props.wave === null ? null : `Wave ${String(props.wave)}`,
    ].filter((part) => part !== null);
    return parts.length === 0 ? null : parts.join(' · ');
  }
}
