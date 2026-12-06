import { randomUUID } from 'node:crypto';

import type { MissionStatus } from '@good-ground-collective/agentic-communication-standards';

import type {
  MissionStatusKey,
  MissionStatusLookup,
  MissionStatusRecord,
  MissionStatusUpsertResult,
} from '#src/missions/contracts/mission-status-record.ts';
import { MissionStatusKeys } from '#src/missions/repositories/mission-statuses/mission-status-keys.ts';
import type { MissionStatusRepository } from '#src/missions/repositories/mission-statuses/mission-status-repository.ts';

/** Mission snapshots held in memory, with the same rules as the Postgres repository. */
export class InMemoryMissionStatuses implements MissionStatusRepository {
  private readonly stored = new Map<string, MissionStatusRecord>();

  size(): number {
    return this.stored.size;
  }

  async upsert(props: {
    ownerUserId: string;
    principalId: string;
    message: MissionStatus;
  }): Promise<MissionStatusUpsertResult> {
    const { message } = props;
    const key = MissionStatusKeys.of(props);
    const emittedAt = new Date(message.emittedAt);
    const existing = this.stored.get(InMemoryMissionStatuses.slot(key));
    if (
      existing !== undefined &&
      existing.emittedAt.getTime() >= emittedAt.getTime()
    ) {
      return { kind: 'unchanged' };
    }

    const status: MissionStatusRecord = {
      id: existing?.id ?? randomUUID(),
      ...key,
      reportedBy: props.principalId,
      sessionId: message.payload.sessionId,
      harness: message.payload.harness,
      message: structuredClone(message),
      emittedAt,
      receivedAt: new Date(),
    };
    this.stored.set(InMemoryMissionStatuses.slot(key), status);
    return { kind: 'stored', status: structuredClone(status) };
  }

  async find(key: MissionStatusKey): Promise<MissionStatusRecord | null> {
    const status = this.stored.get(InMemoryMissionStatuses.slot(key));
    return status === undefined ? null : structuredClone(status);
  }

  async latestFor(
    lookup: MissionStatusLookup,
  ): Promise<MissionStatusRecord | null> {
    const fits = [...this.stored.values()].filter(
      (status) =>
        status.ownerUserId === lookup.ownerUserId &&
        status.scopeKind === lookup.scopeKind &&
        status.scopeId === lookup.scopeId &&
        (lookup.repository === undefined ||
          status.repository.toLowerCase() ===
            lookup.repository.toLowerCase()) &&
        (lookup.owner === undefined ||
          status.repository
            .toLowerCase()
            .startsWith(`${lookup.owner.toLowerCase()}/`)),
    );
    const [newest] = fits.toSorted(
      (left, right) => right.emittedAt.getTime() - left.emittedAt.getTime(),
    );
    return newest === undefined ? null : structuredClone(newest);
  }

  private static slot(key: MissionStatusKey): string {
    return JSON.stringify([
      key.ownerUserId,
      key.repository,
      key.scopeKind,
      key.scopeId,
    ]);
  }
}
