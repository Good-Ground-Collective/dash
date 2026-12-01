import { z } from 'zod';
import { dueBuckets } from '#lib/api/objectives-contracts.ts';

export { dueBuckets };

export type DueBucket = (typeof dueBuckets)[number];

const isoDateSchema = z.iso.date();

const dayMilliseconds = 86_400_000;

/** Sorts a due date into the buckets a person plans by, on the calendar day it is for them rather than for the server. */
export class DueBuckets {
  /** `YYYY-MM-DD` for the day `now` falls on in `timeZone`. A zone the runtime doesn't know reads as UTC. */
  static today(props: { now: Date; timeZone: string }): string {
    try {
      return DueBuckets.dayIn(props.now, props.timeZone);
    } catch (error) {
      if (error instanceof RangeError)
        return DueBuckets.dayIn(props.now, 'UTC');
      throw error;
    }
  }

  /** The Sunday that closes the calendar week `today` is in; `today` itself on a Sunday. */
  static weekEnd(today: string): string {
    const start = Date.parse(`${today}T00:00:00Z`);
    const weekday = new Date(start).getUTCDay();
    const daysLeft = (7 - weekday) % 7;
    return new Date(start + daysLeft * dayMilliseconds)
      .toISOString()
      .slice(0, 10);
  }

  /** Overdue is before `today`, this week runs through the coming Sunday, later is after that. */
  static of(props: { dueDate: string | null; today: string }): DueBucket {
    const { dueDate, today } = props;
    if (dueDate === null) return 'none';
    if (dueDate < today) return 'overdue';
    return dueDate <= DueBuckets.weekEnd(today) ? 'week' : 'later';
  }

  private static dayIn(now: Date, timeZone: string): string {
    return isoDateSchema.parse(
      new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(now),
    );
  }
}
