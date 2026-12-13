import { z } from 'zod';
import type { AgentTone } from '#lib/agents/agent-wording.ts';
import { RelativeTime } from '#lib/github-feed/relative-time.ts';
import {
  type MissionHealthStatus,
  type MissionState,
  MissionWording,
  missionStates,
} from '#lib/objectives/mission/mission-wording.ts';

/** Three missed reports: reporters send about once a minute. */
export const missionSilenceLimitMilliseconds = 3 * 60 * 1000;

export const missionHealthPropsSchema = z.object({
  state: z.enum(missionStates),
  receivedAt: z
    .date()
    .describe(
      "When Mission Control got the newest report, on Mission Control's clock.",
    ),
  goAheadGivenAt: z
    .string()
    .nullable()
    .default(null)
    .transform((given) => {
      if (given === null) return null;
      const when = new Date(given);
      return Number.isNaN(when.getTime()) ? null : when;
    })
    .describe(
      'When the person gave the go-ahead, from the stored run; null when the snapshot carries none.',
    ),
});

export type MissionHealthProps = z.input<typeof missionHealthPropsSchema>;

/** How alive a run looks at a given moment. */
export interface MissionHealthReading {
  status: MissionHealthStatus;
  label: string;
  tone: AgentTone;
  /** How long ago the newest report arrived: “just now”, “2 minutes ago”. */
  reportedAgo: string;
  /** How long ago the go-ahead was given; null when the snapshot carries no stored run. */
  goAheadAgo: string | null;
}

/** The run's status the header shows, derived here because the mission report carries no run status: a complete run stays complete however long ago it reported, then a run whose newest report is over three minutes old has stopped reporting, and otherwise the run is waiting on the person or running. The age is measured from when Mission Control received the report (`receivedAt`) against the viewer's clock (the `now` passed to `stateAt`). */
export class MissionHealth {
  private readonly state: MissionState;
  private readonly receivedAt: Date;
  private readonly goAheadGivenAt: Date | null;

  constructor(props: MissionHealthProps) {
    const parsed = missionHealthPropsSchema.parse(props);
    this.state = parsed.state;
    this.receivedAt = parsed.receivedAt;
    this.goAheadGivenAt = parsed.goAheadGivenAt;
  }

  /** The run's health at `now`: a report exactly three minutes old is not yet silent. */
  stateAt(now: Date): MissionHealthReading {
    const silent =
      this.state !== 'complete' &&
      now.getTime() - this.receivedAt.getTime() >
        missionSilenceLimitMilliseconds;
    const status: MissionHealthStatus = silent ? 'silent' : this.state;

    return {
      status,
      label: MissionWording.healthLabel(status),
      tone: MissionWording.healthTone(status),
      reportedAgo: RelativeTime.since(this.receivedAt, now),
      goAheadAgo:
        this.goAheadGivenAt === null
          ? null
          : RelativeTime.since(this.goAheadGivenAt, now),
    };
  }
}
