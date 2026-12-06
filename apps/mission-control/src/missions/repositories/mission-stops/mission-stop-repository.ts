import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';

import { missionStopClaimLimit } from '#src/missions/contracts/mission-stop.ts';
import type {
  MissionStopDeliveryResult,
  MissionStopRecord,
  MissionStopRequestResult,
  NewMissionStop,
} from '#src/missions/contracts/mission-stop-record.ts';
import { MissionStopConflictError } from '#src/missions/errors.ts';
import { missionStopTable } from '#src/missions/repositories/mission-stops/mission-stops-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleMissionStopRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** Which session's stops to read: the ones addressed to the key that reported it. */
export interface MissionStopSession {
  reportedBy: string;
  sessionId: string;
}

export interface MissionStopRepository {
  /** Stores `stop` unless one for the same key and session is still pending, in which case that one is answered and nothing is stored. */
  request(stop: NewMissionStop): Promise<MissionStopRequestResult>;
  /** The newest stop asked for over the session, delivered or not, or `null` when there is none. */
  latestFor(session: MissionStopSession): Promise<MissionStopRecord | null>;
  /** The key's pending stops, oldest first and at most 100. Nothing is marked, so a stop that is not acknowledged comes back on the next claim. */
  claimPending(principalId: string): Promise<MissionStopRecord[]>;
  /** Marks the key's pending stops among `ids` as delivered. Ids that are not the key's, or not pending, are reported as ignored. */
  markDelivered(
    principalId: string,
    ids: readonly string[],
  ): Promise<MissionStopDeliveryResult>;
}

export class DrizzleMissionStopRepository implements MissionStopRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleMissionStopRepositoryPropsSchema>) {
    this.database =
      drizzleMissionStopRepositoryPropsSchema.parse(props).database;
  }

  /** A pending stop delivered between the insert and the read leaves nothing to answer, so the insert is tried once more. */
  async request(stop: NewMissionStop): Promise<MissionStopRequestResult> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const [created] = await this.database.orm
        .insert(missionStopTable)
        .values(stop)
        .onConflictDoNothing()
        .returning();
      if (created !== undefined) {
        return { kind: 'requested', stop: created };
      }
      const [pending] = await this.database.orm
        .select()
        .from(missionStopTable)
        .where(
          and(
            eq(missionStopTable.reportedBy, stop.reportedBy),
            eq(missionStopTable.sessionId, stop.sessionId),
            isNull(missionStopTable.deliveredAt),
          ),
        )
        .limit(1);
      if (pending !== undefined) {
        return { kind: 'pending', stop: pending };
      }
    }
    throw new MissionStopConflictError();
  }

  async latestFor(
    session: MissionStopSession,
  ): Promise<MissionStopRecord | null> {
    const [row] = await this.database.orm
      .select()
      .from(missionStopTable)
      .where(
        and(
          eq(missionStopTable.reportedBy, session.reportedBy),
          eq(missionStopTable.sessionId, session.sessionId),
        ),
      )
      .orderBy(desc(missionStopTable.requestedAt), desc(missionStopTable.id))
      .limit(1);
    return row ?? null;
  }

  async claimPending(principalId: string): Promise<MissionStopRecord[]> {
    return this.database.orm
      .select()
      .from(missionStopTable)
      .where(
        and(
          eq(missionStopTable.reportedBy, principalId),
          isNull(missionStopTable.deliveredAt),
        ),
      )
      .orderBy(asc(missionStopTable.requestedAt), asc(missionStopTable.id))
      .limit(missionStopClaimLimit);
  }

  async markDelivered(
    principalId: string,
    ids: readonly string[],
  ): Promise<MissionStopDeliveryResult> {
    if (ids.length === 0) {
      return { delivered: [], ignoredIds: [] };
    }
    const delivered = await this.database.orm
      .update(missionStopTable)
      .set({ deliveredAt: new Date() })
      .where(
        and(
          inArray(missionStopTable.id, [...ids]),
          eq(missionStopTable.reportedBy, principalId),
          isNull(missionStopTable.deliveredAt),
        ),
      )
      .returning();
    const deliveredIds = new Set(delivered.map(({ id }) => id));
    return {
      delivered,
      ignoredIds: ids.filter((id) => !deliveredIds.has(id)),
    };
  }
}
