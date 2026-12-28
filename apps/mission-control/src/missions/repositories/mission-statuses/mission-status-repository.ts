import type { MissionStatus } from '@good-ground-collective/agentic-communication-standards';
import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import type {
  MissionStatusKey,
  MissionStatusLookup,
  MissionStatusRecord,
  MissionStatusUpsertResult,
} from '#src/missions/contracts/mission-status-record.ts';
import { MissionStatusKeys } from '#src/missions/repositories/mission-statuses/mission-status-keys.ts';
import { MissionStatusRows } from '#src/missions/repositories/mission-statuses/mission-status-rows.ts';
import { missionStatusTable } from '#src/missions/repositories/mission-statuses/mission-statuses-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleMissionStatusRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface MissionStatusRepository {
  /**
   * Keeps `message` as the workspace's latest snapshot for its repository and scope when none is
   * kept yet or the kept one was emitted earlier. A report emitted at the same time or earlier
   * changes nothing.
   */
  upsert(props: {
    workspaceId: string;
    principalId: string;
    message: MissionStatus;
  }): Promise<MissionStatusUpsertResult>;
  /** The kept snapshot, or `null` when there is none. */
  find(key: MissionStatusKey): Promise<MissionStatusRecord | null>;
  /** The workspace's newest snapshot of the scope that was reported within `repository`, or within any repository `owner` owns, whichever is given; the newest by `emittedAt` when several fit. `null` when none does. Names compare without regard to case, as GitHub's do. */
  latestFor(lookup: MissionStatusLookup): Promise<MissionStatusRecord | null>;
}

export class DrizzleMissionStatusRepository implements MissionStatusRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleMissionStatusRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleMissionStatusRepositoryPropsSchema.parse(props).database;
  }

  async upsert(props: {
    workspaceId: string;
    principalId: string;
    message: MissionStatus;
  }): Promise<MissionStatusUpsertResult> {
    const { message } = props;
    const key = MissionStatusKeys.of(props);
    const [stored] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .insert(missionStatusTable)
        .values({
          ...key,
          reportedBy: props.principalId,
          sessionId: message.payload.sessionId,
          harness: message.payload.harness,
          message,
          emittedAt: new Date(message.emittedAt),
        })
        .onConflictDoUpdate({
          target: [
            missionStatusTable.workspaceId,
            missionStatusTable.repository,
            missionStatusTable.scopeKind,
            missionStatusTable.scopeId,
          ],
          set: {
            reportedBy: sql`excluded.reported_by`,
            sessionId: sql`excluded.session_id`,
            harness: sql`excluded.harness`,
            message: sql`excluded.message`,
            emittedAt: sql`excluded.emitted_at`,
            receivedAt: sql`now()`,
          },
          setWhere: sql`${missionStatusTable.emittedAt} < excluded.emitted_at`,
        })
        .returning(),
    );
    return stored === undefined
      ? { kind: 'unchanged' }
      : { kind: 'stored', status: MissionStatusRows.record(stored) };
  }

  async find(key: MissionStatusKey): Promise<MissionStatusRecord | null> {
    const [row] = await this.database.inWorkspace(key.workspaceId, (tx) =>
      tx
        .select()
        .from(missionStatusTable)
        .where(
          and(
            eq(missionStatusTable.workspaceId, key.workspaceId),
            eq(missionStatusTable.repository, key.repository),
            eq(missionStatusTable.scopeKind, key.scopeKind),
            eq(missionStatusTable.scopeId, key.scopeId),
          ),
        )
        .limit(1),
    );
    return row === undefined ? null : MissionStatusRows.record(row);
  }

  async latestFor(
    lookup: MissionStatusLookup,
  ): Promise<MissionStatusRecord | null> {
    const lowered = sql`lower(${missionStatusTable.repository})`;
    const [row] = await this.database.inWorkspace(lookup.workspaceId, (tx) =>
      tx
        .select()
        .from(missionStatusTable)
        .where(
          and(
            eq(missionStatusTable.workspaceId, lookup.workspaceId),
            eq(missionStatusTable.scopeKind, lookup.scopeKind),
            eq(missionStatusTable.scopeId, lookup.scopeId),
            lookup.repository === undefined
              ? undefined
              : sql`${lowered} = ${lookup.repository.toLowerCase()}`,
            lookup.owner === undefined
              ? undefined
              : sql`starts_with(${lowered}, ${`${lookup.owner.toLowerCase()}/`})`,
          ),
        )
        .orderBy(desc(missionStatusTable.emittedAt))
        .limit(1),
    );
    return row === undefined ? null : MissionStatusRows.record(row);
  }
}
