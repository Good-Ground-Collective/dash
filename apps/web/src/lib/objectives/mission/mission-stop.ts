import { z } from 'zod';
import type { ObjectiveMissionReport } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import type { MissionStopState } from '#lib/objectives/mission/mission-wording.ts';

/**
 * How long a stop may wait for delivery before Mission Control expires it; mirrors the server's bound in
 * `apps/mission-control/src/missions/contracts/mission-stop.ts`, as does
 * `apps/ios/Dash/Objectives/Models/Mission/MissionStopRequest.swift`.
 */
export const missionStopExpiryMilliseconds = 6 * 60 * 60 * 1000;

export const missionStopPropsSchema = z.object({
  stop: z.custom<ObjectiveMissionReport['stop']>(),
  complete: z.boolean(),
});

export type MissionStopProps = z.input<typeof missionStopPropsSchema>;

/** The request to stop a mission as the panel reads it: where it stands at a given moment, and whether it may be asked for. */
export class MissionStop {
  /** When a pending stop expires on its own; null once it was delivered or expired, or when none was asked for. */
  readonly expiresAt: Date | null;
  private readonly stop: ObjectiveMissionReport['stop'];
  private readonly complete: boolean;

  constructor(props: MissionStopProps) {
    const { stop, complete } = missionStopPropsSchema.parse(props);
    this.stop = stop;
    this.complete = complete;
    this.expiresAt =
      stop === null || stop.deliveredAt !== null || stop.expiredAt !== null
        ? null
        : new Date(stop.requestedAt.getTime() + missionStopExpiryMilliseconds);
  }

  /** Where the stop stands at `now`: a pending stop past the expiry bound reads as expired before any refetch says so. */
  stateAt(now: Date): MissionStopState {
    if (this.stop === null) return 'none';
    if (this.stop.deliveredAt !== null) return 'delivered';
    if (this.stop.expiredAt !== null) return 'expired';
    return this.expiresAt !== null && now >= this.expiresAt
      ? 'expired'
      : 'requested';
  }

  /** Whether the Stop button is offered at `now`: not over a complete mission, and not while a stop is waiting or delivered. */
  canAskAt(now: Date): boolean {
    const state = this.stateAt(now);
    return !this.complete && (state === 'none' || state === 'expired');
  }
}
