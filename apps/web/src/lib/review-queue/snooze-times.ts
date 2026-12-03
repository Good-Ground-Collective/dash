import {
  fromDate,
  getDayOfWeek,
  toCalendarDate,
  toZoned,
} from '@internationalized/date';

export type SnoozeOptionKey = 'twoHours' | 'tomorrow' | 'monday';

/** One choice in the snooze picker, with the absolute time it ends. */
export interface SnoozeOption {
  key: SnoozeOptionKey;
  label: string;
  until: Date;
}

const twoHoursMs = 2 * 60 * 60 * 1000;
const morningHour = 9;
const mondayIndex = 1;

/** The times a review request can be snoozed to, read on the viewer's own clock and calendar. */
export class SnoozeTimes {
  /** 2 hours from now, tomorrow at 9:00 and the coming Monday at 9:00, a week ahead when today is Monday. */
  static options(props: { now: Date; timeZone: string }): SnoozeOption[] {
    const { now, timeZone } = props;
    const today = toCalendarDate(fromDate(now, timeZone));
    const daysToMonday =
      (mondayIndex - getDayOfWeek(today, 'en-US') + 7) % 7 || 7;
    const morning = (days: number): Date =>
      toZoned(today.add({ days }), timeZone)
        .set({ hour: morningHour })
        .toDate();

    return [
      {
        key: 'twoHours',
        label: '2 hours',
        until: new Date(now.getTime() + twoHoursMs),
      },
      { key: 'tomorrow', label: 'Tomorrow', until: morning(1) },
      { key: 'monday', label: 'Monday', until: morning(daysToMonday) },
    ];
  }

  /** The time as the picker shows it, such as “Thu 9:00 AM”, in the viewer's time zone. */
  static clockLabel(props: { until: Date; timeZone: string }): string {
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: props.timeZone,
    }).format(props.until);
  }
}
