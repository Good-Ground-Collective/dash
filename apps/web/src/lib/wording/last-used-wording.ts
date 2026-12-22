import { MissionControlError } from '#lib/api/mission-control-error.ts';

const dateFormat = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});

const relativeFormat = new Intl.RelativeTimeFormat('en-US', {
  numeric: 'auto',
});

interface RelativeUnit {
  name: Intl.RelativeTimeFormatUnit;
  seconds: number;
}

const day = 86_400;
const hour = 3600;
const minute = 60;

/** The wording shared by pages that show when something was last used, and explain Mission Control's errors. */
export class LastUsedWording {
  private readonly messages: ReadonlyMap<string, string>;

  /** `messages` maps Mission Control error codes to the sentence for this page. */
  constructor(props: { messages: ReadonlyMap<string, string> }) {
    this.messages = props.messages;
  }

  /** “Never used”, “Used just now”, “Used 4 minutes ago” or, after 30 days, “Last used Aug 28, 2026”. A time ahead of `now` or within a minute of it is “Used just now”. */
  used(lastUsedAt: Date | null, now: Date): string {
    if (lastUsedAt === null) return 'Never used';
    const seconds = Math.round((lastUsedAt.getTime() - now.getTime()) / 1000);
    if (seconds > -minute) return 'Used just now';

    if (seconds <= -30 * day) return `Last used ${this.date(lastUsedAt)}`;

    const unit = LastUsedWording.unit(Math.abs(seconds));
    return `Used ${relativeFormat.format(Math.round(seconds / unit.seconds), unit.name)}`;
  }

  /** “Nov 26, 2026”, in UTC. */
  date(value: Date): string {
    return dateFormat.format(value);
  }

  /** A sentence for the person, from Mission Control's error code or message. */
  explain(cause: unknown): string {
    if (!(cause instanceof MissionControlError)) {
      return 'Something went wrong. Try again.';
    }
    return this.messages.get(cause.code) ?? cause.message;
  }

  /** The largest unit that fits `elapsed` seconds, given at least a minute. */
  private static unit(elapsed: number): RelativeUnit {
    if (elapsed >= day) return { name: 'day', seconds: day };
    if (elapsed >= hour) return { name: 'hour', seconds: hour };
    return { name: 'minute', seconds: minute };
  }
}
