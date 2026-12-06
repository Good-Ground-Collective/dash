import type {
  MissionStopDeliveryResult,
  MissionStopRecord,
  MissionStopRequestResult,
  NewMissionStop,
} from '#src/missions/contracts/mission-stop-record.ts';
import { missionStopClaimLimit } from '#src/missions/contracts/mission-stop.ts';
import type {
  MissionStopRepository,
  MissionStopSession,
} from '#src/missions/repositories/mission-stops/mission-stop-repository.ts';

/** Stop requests held in memory, with the same rules as the Postgres repository. */
export class InMemoryMissionStops implements MissionStopRepository {
  private readonly stored = new Map<string, MissionStopRecord>();

  /** Every stop kept, oldest request first. */
  all(): MissionStopRecord[] {
    return InMemoryMissionStops.oldestFirst([...this.stored.values()]).map(
      (stop) => structuredClone(stop),
    );
  }

  async request(stop: NewMissionStop): Promise<MissionStopRequestResult> {
    const pending = [...this.stored.values()].find(
      (kept) =>
        kept.reportedBy === stop.reportedBy &&
        kept.sessionId === stop.sessionId &&
        kept.deliveredAt === null,
    );
    if (pending !== undefined) {
      return { kind: 'pending', stop: structuredClone(pending) };
    }
    const created: MissionStopRecord = {
      ...structuredClone(stop),
      deliveredAt: null,
    };
    this.stored.set(created.id, created);
    return { kind: 'requested', stop: structuredClone(created) };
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
    return newest === undefined ? null : structuredClone(newest);
  }

  async claimPending(principalId: string): Promise<MissionStopRecord[]> {
    const pending = [...this.stored.values()].filter(
      (stop) => stop.reportedBy === principalId && stop.deliveredAt === null,
    );
    return InMemoryMissionStops.oldestFirst(pending)
      .slice(0, missionStopClaimLimit)
      .map((stop) => structuredClone(stop));
  }

  async markDelivered(
    principalId: string,
    ids: readonly string[],
  ): Promise<MissionStopDeliveryResult> {
    const now = new Date();
    const delivered: MissionStopRecord[] = [];
    for (const id of new Set(ids)) {
      const stop = this.stored.get(id);
      if (
        stop !== undefined &&
        stop.reportedBy === principalId &&
        stop.deliveredAt === null
      ) {
        stop.deliveredAt = now;
        delivered.push(structuredClone(stop));
      }
    }
    const deliveredIds = new Set(delivered.map(({ id }) => id));
    return {
      delivered,
      ignoredIds: ids.filter((id) => !deliveredIds.has(id)),
    };
  }

  private static oldestFirst(stops: MissionStopRecord[]): MissionStopRecord[] {
    return stops.toSorted(
      (left, right) =>
        left.requestedAt.getTime() - right.requestedAt.getTime() ||
        left.id.localeCompare(right.id),
    );
  }
}
