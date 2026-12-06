import { missionStopExpiryMilliseconds } from '#src/missions/contracts/mission-stop.ts';

/** When an undelivered stop stops being offered, judged against a clock the repositories share. */
export class MissionStopExpiry {
  /** Stops requested at or before this moment have waited past the bound at `now`. */
  static cutoff(now: Date): Date {
    return new Date(now.getTime() - missionStopExpiryMilliseconds);
  }

  /** When a stop requested at `requestedAt` expires. */
  static expiresAt(requestedAt: Date): Date {
    return new Date(requestedAt.getTime() + missionStopExpiryMilliseconds);
  }

  /** The expiry to report for a stop: none once delivered, the recorded one if set, else the bound's moment when `now` has passed it. */
  static reported(props: {
    requestedAt: Date;
    deliveredAt: Date | null;
    expiredAt: Date | null;
    now: Date;
  }): Date | null {
    if (props.deliveredAt !== null) {
      return null;
    }
    if (props.expiredAt !== null) {
      return props.expiredAt;
    }
    const expiresAt = MissionStopExpiry.expiresAt(props.requestedAt);
    return expiresAt.getTime() <= props.now.getTime() ? expiresAt : null;
  }
}
