import type { FiveHour } from '#lib/api/claude-tokens/claude-token-contracts.ts';

export type FiveHourTone = 'ok' | 'warn' | 'bad';

export interface FiveHourUsage {
  /** 0 to 100, or `null` when the reading didn't say how much is used. */
  percent: number | null;
  tone: FiveHourTone;
  /** When the window the percentage belongs to ends, if that is known and still ahead. */
  resetsAt: string | null;
}

const warnFrom = 75;
const badFrom = 90;

/** What a token's latest 5-hour reading means at a given moment. */
export class FiveHourReading {
  /**
   * `null` before the first reading. Once the reset time has passed the window is unused. A
   * rejected token has none of its window left, whether or not the reading says how much is used.
   */
  static of(fiveHour: FiveHour | null, now: Date): FiveHourUsage | null {
    if (fiveHour === null) return null;
    const { utilization, resetsAt, status } = fiveHour;
    if (resetsAt !== null && Date.parse(resetsAt) <= now.getTime()) {
      return { percent: 0, tone: 'ok', resetsAt: null };
    }

    const rejected = status === 'rejected';
    const used = utilization ?? (rejected ? 1 : null);
    const percent =
      used === null ? null : Math.round(Math.min(100, Math.max(0, used * 100)));
    return {
      percent,
      tone: rejected ? 'bad' : FiveHourReading.tone(percent ?? 0),
      resetsAt,
    };
  }

  /** “Resets 3:40 PM”, on the clock of the given time zone. */
  static resetLabel(resetsAt: string, timeZone: string): string {
    const time = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(resetsAt));
    return `Resets ${time}`;
  }

  private static tone(percent: number): FiveHourTone {
    if (percent >= badFrom) return 'bad';
    return percent >= warnFrom ? 'warn' : 'ok';
  }
}
