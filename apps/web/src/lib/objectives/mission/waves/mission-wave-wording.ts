import type { AgentTone } from '#lib/agents/agent-wording.ts';
import type {
  MissionTicketState,
  MissionWave,
} from '#lib/objectives/mission/mission-rows.ts';
import {
  type MissionWaveStanding,
  MissionWording,
} from '#lib/objectives/mission/mission-wording.ts';

const standingTones = {
  done: 'ok',
  now: 'warn',
  blocked: 'muted',
} satisfies Record<MissionWaveStanding, AgentTone>;

const ticketStateTones = {
  building: 'muted',
  inReview: 'muted',
  blocked: 'muted',
  ready: 'muted',
  awaitingYou: 'warn',
  done: 'ok',
} satisfies Record<MissionTicketState, AgentTone>;

/** The words and tones of the wave cards and of the current epic's wave. */
export class MissionWaveWording {
  /** The title of the group of finished tickets whose planned wave is unknown. */
  static readonly DONE_GROUP = 'Done';

  static title(number: number): string {
    return `Wave ${String(number)}`;
  }

  static pill(wave: {
    standing: MissionWaveStanding;
    done: number;
    total: number;
  }): string {
    const standing = MissionWording.standingLabel(wave.standing);
    return `${standing} · ${String(wave.done)} of ${String(wave.total)}`;
  }

  static doneGroupPill(total: number): string {
    return total === 1 ? '1 ticket' : `${String(total)} tickets`;
  }

  static standingTone(standing: MissionWaveStanding): AgentTone {
    return standingTones[standing];
  }

  static ticketTone(state: MissionTicketState): AgentTone {
    return ticketStateTones[state];
  }

  /** “Now · Wave 2 of 4” for the epic in flight, or “Now” when none of its waves is open. */
  static currentEpic(waves: MissionWave[]): string {
    const now = MissionWording.epicStateLabel('now');
    const current = waves.find(({ standing }) => standing === 'now')?.number;
    const last = waves.at(-1)?.number;
    if (
      current === undefined ||
      current === null ||
      last === undefined ||
      last === null
    ) {
      return now;
    }
    return `${now} · ${MissionWaveWording.title(current)} of ${String(last)}`;
  }
}
