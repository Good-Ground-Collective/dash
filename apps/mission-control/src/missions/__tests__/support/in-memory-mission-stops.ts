import type {
  MissionStopDeliveryResult,
  MissionStopRecord,
  MissionStopRequestResult,
  NewMissionStop,
} from '#src/missions/contracts/mission-stop-record.ts';
import { missionStopClaimLimit } from '#src/missions/contracts/mission-stop.ts';
import { MissionStopExpiry } from '#src/missions/repositories/mission-stops/mission-stop-expiry.ts';
import type {
  MissionStopRecipient,
  MissionStopRepository,
  MissionStopSession,
} from '#src/missions/repositories/mission-stops/mission-stop-repository.ts';

/** Stop requests held in memory, with the same rules as the Postgres repository. */
export class InMemoryMissionStops implements MissionStopRepository {
  private readonly stored = new Map<string, MissionStopRecord>();
  private readonly now: () => Date;

  constructor(props: { now?: () => Date } = {}) {
    this.now = props.now ?? (() => new Date());
  }

  /** Every stop kept, oldest request first. */
  all(): MissionStopRecord[] {
    return InMemoryMissionStops.oldestFirst([...this.stored.values()]).map(
      (stop) => this.view(stop),
    );
  }

  async request(props: {
    workspaceId: string;
    stop: NewMissionStop;
  }): Promise<MissionStopRequestResult> {
    const { stop } = props;
    const waiting = [...this.stored.values()].find(
      (kept) =>
        kept.reportedBy === stop.reportedBy &&
        kept.sessionId === stop.sessionId &&
        kept.deliveredAt === null &&
        kept.expiredAt === null,
    );
    if (waiting !== undefined) {
      const expiredAt = this.expiredAt(waiting);
      if (expiredAt === null) {
        return { kind: 'pending', stop: this.view(waiting) };
      }
      waiting.expiredAt = expiredAt;
    }
    const created: MissionStopRecord = {
      ...structuredClone(stop),
      deliveredAt: null,
      expiredAt: null,
    };
    this.stored.set(created.id, created);
    return { kind: 'requested', stop: this.view(created) };
  }

  async latestFor(
    session: MissionStopSession,
  ): Promise<MissionStopRecord | null> {
    const fits = [...this.stored.values()].filter(
      (stop) =>
        stop.reportedBy === session.reportedBy &&
        stop.sessionId === session.sessionId,
    );
    const newest = InMemoryMissionStops.oldestFirst(fits).at(-1);
    return newest === undefined ? null : this.view(newest);
  }

  async claimPending(
    recipient: MissionStopRecipient,
  ): Promise<MissionStopRecord[]> {
    const pending = [...this.stored.values()].filter(
      (stop) =>
        stop.reportedBy === recipient.principalId &&
        stop.deliveredAt === null &&
        this.expiredAt(stop) === null,
    );
    return InMemoryMissionStops.oldestFirst(pending)
      .slice(0, missionStopClaimLimit)
      .map((stop) => this.view(stop));
  }

  async markDelivered(
    recipient: MissionStopRecipient,
    ids: readonly string[],
  ): Promise<MissionStopDeliveryResult> {
    const now = new Date();
    const delivered: MissionStopRecord[] = [];
    for (const id of new Set(ids)) {
      const stop = this.stored.get(id);
      if (
        stop !== undefined &&
        stop.reportedBy === recipient.principalId &&
        stop.deliveredAt === null
      ) {
        stop.deliveredAt = now;
        delivered.push(this.view(stop));
      }
    }
    const deliveredIds = new Set(delivered.map(({ id }) => id));
    return {
      delivered,
      ignoredIds: ids.filter((id) => !deliveredIds.has(id)),
    };
  }

  private expiredAt(stop: MissionStopRecord): Date | null {
    return MissionStopExpiry.reported({ ...stop, now: this.now() });
  }

  private view(stop: MissionStopRecord): MissionStopRecord {
    return { ...structuredClone(stop), expiredAt: this.expiredAt(stop) };
  }

  private static oldestFirst(stops: MissionStopRecord[]): MissionStopRecord[] {
    return stops.toSorted(
      (left, right) =>
        left.requestedAt.getTime() - right.requestedAt.getTime() ||
        left.id.localeCompare(right.id),
    );
  }
}
