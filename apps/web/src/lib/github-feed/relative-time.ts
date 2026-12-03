const units: readonly { unit: Intl.RelativeTimeFormatUnit; seconds: number }[] =
  [
    { unit: 'year', seconds: 365 * 24 * 60 * 60 },
    { unit: 'month', seconds: 30 * 24 * 60 * 60 },
    { unit: 'week', seconds: 7 * 24 * 60 * 60 },
    { unit: 'day', seconds: 24 * 60 * 60 },
    { unit: 'hour', seconds: 60 * 60 },
    { unit: 'minute', seconds: 60 },
  ];

const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** How long ago something happened, in the words a row shows. */
export class RelativeTime {
  /** “just now” under a minute, then “5 minutes ago”, “yesterday”, “3 weeks ago”. A time in the future reads as just now. The age is measured against `now`, which defaults to the current time. */
  static since(when: Date, now: Date = new Date()): string {
    const seconds = Math.max(0, (now.getTime() - when.getTime()) / 1000);
    const match = units.find((entry) => seconds >= entry.seconds);
    if (match === undefined) return 'just now';
    return format.format(-Math.floor(seconds / match.seconds), match.unit);
  }

  /** “in 2 hours”, “tomorrow”, “in 3 days”, or “any moment now” under a minute or once the time has passed. */
  static until(when: Date, now: Date = new Date()): string {
    const seconds = Math.max(0, (when.getTime() - now.getTime()) / 1000);
    const at = units.findIndex((entry) => seconds >= entry.seconds);
    const match = units[at];
    if (match === undefined) return 'any moment now';
    const count = Math.round(seconds / match.seconds);
    const larger = units[at - 1];
    if (larger !== undefined && count * match.seconds >= larger.seconds) {
      return format.format(1, larger.unit);
    }
    return format.format(count, match.unit);
  }

  /** Strict: exactly `minutes` ago is not older. */
  static olderThan(props: { when: Date; minutes: number }): boolean {
    return Date.now() - props.when.getTime() > props.minutes * 60 * 1000;
  }
}
