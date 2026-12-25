const millisecondsPerDay = 24 * 60 * 60 * 1000;
const saturday = 6;
const sunday = 0;

/**
 * Calendar and working days as a person lives them in their own time zone. Working days are
 * Monday to Friday, with no holidays.
 */
export class WorkingDays {
  /** The `YYYY-MM-DD` date it is in `timeZone` at `instant`. */
  static dateIn(props: { instant: Date; timeZone: string }): string {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: props.timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(props.instant);
    const value = (type: Intl.DateTimeFormatPartTypes): string =>
      parts.find((part) => part.type === type)?.value ?? '';

    return `${value('year')}-${value('month')}-${value('day')}`;
  }

  /** Calendar days from the `YYYY-MM-DD` date `from` to `to`. */
  static daysBetween(from: string, to: string): number {
    return Math.round((Date.parse(to) - Date.parse(from)) / millisecondsPerDay);
  }

  /**
   * The working days after the local date of `from`, up to and including the local date of `to`.
   * A ticket last updated on a Monday is 3 working days old on the Thursday.
   */
  static between(props: { from: Date; to: Date; timeZone: string }): number {
    const { timeZone } = props;
    const first = Date.parse(
      WorkingDays.dateIn({ instant: props.from, timeZone }),
    );
    const last = Date.parse(
      WorkingDays.dateIn({ instant: props.to, timeZone }),
    );

    let count = 0;
    for (
      let day = first + millisecondsPerDay;
      day <= last;
      day += millisecondsPerDay
    ) {
      const weekday = new Date(day).getUTCDay();
      if (weekday !== saturday && weekday !== sunday) {
        count += 1;
      }
    }
    return count;
  }
}
