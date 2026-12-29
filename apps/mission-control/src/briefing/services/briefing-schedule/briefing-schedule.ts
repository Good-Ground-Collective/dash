export const defaultBriefingHours: readonly number[] = [7, 9, 12, 17];

/**
 * The briefing is written at the hours each workspace chose, or `defaultBriefingHours`, on the
 * clock of the person it is for, wherever they are.
 */
export class BriefingSchedule {
  /**
   * True when `firedAt` falls in one of `hours` on the person's wall clock. When `hours` is
   * omitted, `defaultBriefingHours` apply. The check follows the zone's daylight-saving rules, so
   * it holds across clock changes. The schedule fires on the UTC hour, so a zone on a 30- or
   * 45-minute offset (India, Nepal) gets its briefing at :30 or :45 rather than on the hour. That
   * is intended.
   */
  static isBriefingHour(props: {
    firedAt: Date;
    timeZone: string;
    hours?: readonly number[] | undefined;
  }): boolean {
    const hour = Number(
      new Intl.DateTimeFormat('en-US', {
        timeZone: props.timeZone,
        hour: 'numeric',
        hourCycle: 'h23',
      }).format(props.firedAt),
    );
    return (props.hours ?? defaultBriefingHours).includes(hour);
  }
}
