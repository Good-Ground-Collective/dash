import { and, asc, desc, eq, gt, inArray, isNull, lte, sql } from 'drizzle-orm';
import { z } from 'zod';

import {
  missionStopClaimLimit,
  missionStopExpiryMilliseconds,
} from '#src/missions/contracts/mission-stop.ts';
import type {
  MissionStopDeliveryResult,
  MissionStopRecord,
  MissionStopRequestResult,
  NewMissionStop,
} from '#src/missions/contracts/mission-stop-record.ts';
import { MissionStopConflictError } from '#src/missions/errors.ts';
import { MissionStopExpiry } from '#src/missions/repositories/mission-stops/mission-stop-expiry.ts';
import { missionStopTable } from '#src/missions/repositories/mission-stops/mission-stops-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

const drizzleMissionStopRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
  now: z
    .custom<() => Date>()
    .default(() => () => new Date())
    .describe('The clock expiry is judged by.'),
});

/** The key stops are addressed to, in the workspace it belongs to. */
export interface MissionStopRecipient {
  workspaceId: string;
  principalId: string;
}

/** Which session's stops to read: the ones addressed to the key that reported it. */
export interface MissionStopSession {
  workspaceId: string;
  reportedBy: string;
  sessionId: string;
}

export interface MissionStopRepository {
  /** Stores `stop` unless one for the same key and session is still pending, in which case that one is answered and nothing is stored. A pending one past the expiry bound is expired first, so it never blocks a new request. */
  request(props: {
    workspaceId: string;
    stop: NewMissionStop;
  }): Promise<MissionStopRequestResult>;
  /** The newest stop asked for over the session, delivered, expired or pending, or `null` when there is none. */
  latestFor(session: MissionStopSession): Promise<MissionStopRecord | null>;
  /** The key's pending stops, oldest first and at most 100; stops past the expiry bound are left out. Nothing is marked, so a stop that is not acknowledged comes back on the next claim. */
  claimPending(recipient: MissionStopRecipient): Promise<MissionStopRecord[]>;
  /** Marks the key's pending stops among `ids` as delivered. Ids that are not the key's, or not pending, are reported as ignored. */
  markDelivered(
    recipient: MissionStopRecipient,
    ids: readonly string[],
  ): Promise<MissionStopDeliveryResult>;
}

export class DrizzleMissionStopRepository implements MissionStopRepository {
  private readonly database: Database;
  private readonly now: () => Date;

  constructor(props: z.input<typeof drizzleMissionStopRepositoryPropsSchema>) {
    const parsed = drizzleMissionStopRepositoryPropsSchema.parse(props);
    this.database = parsed.database;
    this.now = parsed.now;
  }

  /** A pending stop delivered between the insert and the read leaves nothing to answer, so the insert is tried once more. */
  async request(props: {
    workspaceId: string;
    stop: NewMissionStop;
  }): Promise<MissionStopRequestResult> {
    const { stop } = props;
    return this.database.inWorkspace(props.workspaceId, async (tx) => {
      await this.expireStale(tx, stop);
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const [created] = await tx
          .insert(missionStopTable)
          .values(stop)
          .onConflictDoNothing()
          .returning();
        if (created !== undefined) {
          return { kind: 'requested', stop: this.record(created) };
        }
        const [pending] = await tx
          .select()
          .from(missionStopTable)
          .where(
            and(
              eq(missionStopTable.reportedBy, stop.reportedBy),
              eq(missionStopTable.sessionId, stop.sessionId),
              isNull(missionStopTable.deliveredAt),
              isNull(missionStopTable.expiredAt),
            ),
          )
          .limit(1);
        if (pending !== undefined) {
          return { kind: 'pending', stop: this.record(pending) };
        }
      }
      throw new MissionStopConflictError();
    });
  }

  async latestFor(
    session: MissionStopSession,
  ): Promise<MissionStopRecord | null> {
    const [row] = await this.database.inWorkspace(session.workspaceId, (tx) =>
      tx
        .select()
        .from(missionStopTable)
        .where(
          and(
            eq(missionStopTable.reportedBy, session.reportedBy),
            eq(missionStopTable.sessionId, session.sessionId),
          ),
        )
        .orderBy(desc(missionStopTable.requestedAt), desc(missionStopTable.id))
        .limit(1),
    );
    return row === undefined ? null : this.record(row);
  }

  async claimPending(
    recipient: MissionStopRecipient,
  ): Promise<MissionStopRecord[]> {
    const rows = await this.database.inWorkspace(recipient.workspaceId, (tx) =>
      tx
        .select()
        .from(missionStopTable)
        .where(
          and(
            eq(missionStopTable.reportedBy, recipient.principalId),
            isNull(missionStopTable.deliveredAt),
            isNull(missionStopTable.expiredAt),
            gt(
              missionStopTable.requestedAt,
              MissionStopExpiry.cutoff(this.now()),
            ),
          ),
        )
        .orderBy(asc(missionStopTable.requestedAt), asc(missionStopTable.id))
        .limit(missionStopClaimLimit),
    );
    return rows.map((row) => this.record(row));
  }

  async markDelivered(
    recipient: MissionStopRecipient,
    ids: readonly string[],
  ): Promise<MissionStopDeliveryResult> {
    if (ids.length === 0) {
      return { delivered: [], ignoredIds: [] };
    }
    const delivered = await this.database.inWorkspace(
      recipient.workspaceId,
      (tx) =>
        tx
          .update(missionStopTable)
          .set({ deliveredAt: new Date() })
          .where(
            and(
              inArray(missionStopTable.id, [...ids]),
              eq(missionStopTable.reportedBy, recipient.principalId),
              isNull(missionStopTable.deliveredAt),
            ),
          )
          .returning(),
    );
    const deliveredIds = new Set(delivered.map(({ id }) => id));
    return {
      delivered: delivered.map((row) => this.record(row)),
      ignoredIds: ids.filter((id) => !deliveredIds.has(id)),
    };
  }

  /** Marks the key's and session's pending stops past the expiry bound as expired, at the moment they passed it. */
  private async expireStale(
    executor: DatabaseExecutor,
    session: Pick<MissionStopSession, 'reportedBy' | 'sessionId'>,
  ): Promise<void> {
    await executor
      .update(missionStopTable)
      .set({
        expiredAt: sql`${missionStopTable.requestedAt} + make_interval(secs => ${missionStopExpiryMilliseconds / 1000})`,
      })
      .where(
        and(
          eq(missionStopTable.reportedBy, session.reportedBy),
          eq(missionStopTable.sessionId, session.sessionId),
          isNull(missionStopTable.deliveredAt),
          isNull(missionStopTable.expiredAt),
          lte(
            missionStopTable.requestedAt,
            MissionStopExpiry.cutoff(this.now()),
          ),
        ),
      );
  }

  private record(row: typeof missionStopTable.$inferSelect): MissionStopRecord {
    return {
      ...row,
      expiredAt: MissionStopExpiry.reported({ ...row, now: this.now() }),
    };
  }
}
