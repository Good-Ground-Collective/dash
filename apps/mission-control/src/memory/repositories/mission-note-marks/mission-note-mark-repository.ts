import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { MissionNoteMarkRecord } from '#src/memory/contracts/mission-note-mark.ts';
import type { MissionNoteKey } from '#src/memory/contracts/mission-note.ts';
import { missionNoteMarkTable } from '#src/memory/repositories/mission-note-marks/mission-note-marks-table.ts';
import { missionNoteResumeTable } from '#src/memory/repositories/mission-note-marks/mission-note-resumes-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

const drizzleMissionNoteMarkRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface MissionNoteMarkRepository {
  /** Records that the workspace's mission resumed over the scope at `at`, replacing an earlier resume. */
  recordResume(props: { key: MissionNoteKey; at: Date }): Promise<void>;
  /** Records that the person saw the scope's notes at `at`; an earlier sighting is replaced only when `at` is later. */
  recordSeen(props: {
    key: MissionNoteKey;
    ownerUserId: string;
    at: Date;
  }): Promise<void>;
  /** The scope's last resume and the person's own last sighting, or `null` when neither is recorded. */
  find(props: {
    key: MissionNoteKey;
    ownerUserId: string;
  }): Promise<MissionNoteMarkRecord | null>;
}

export class DrizzleMissionNoteMarkRepository implements MissionNoteMarkRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleMissionNoteMarkRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleMissionNoteMarkRepositoryPropsSchema.parse(props).database;
  }

  async recordResume(props: { key: MissionNoteKey; at: Date }): Promise<void> {
    await this.database.inWorkspace(props.key.workspaceId, (tx) =>
      tx
        .insert(missionNoteResumeTable)
        .values({ ...props.key, resumedAt: props.at })
        .onConflictDoUpdate({
          target: [
            missionNoteResumeTable.workspaceId,
            missionNoteResumeTable.repository,
            missionNoteResumeTable.scopeKind,
            missionNoteResumeTable.scopeId,
          ],
          set: { resumedAt: props.at },
        }),
    );
  }

  async recordSeen(props: {
    key: MissionNoteKey;
    ownerUserId: string;
    at: Date;
  }): Promise<void> {
    await this.database.inWorkspace(props.key.workspaceId, (tx) =>
      tx
        .insert(missionNoteMarkTable)
        .values({
          ...props.key,
          ownerUserId: props.ownerUserId,
          seenAt: props.at,
        })
        .onConflictDoUpdate({
          target: [
            missionNoteMarkTable.workspaceId,
            missionNoteMarkTable.ownerUserId,
            missionNoteMarkTable.repository,
            missionNoteMarkTable.scopeKind,
            missionNoteMarkTable.scopeId,
          ],
          set: {
            seenAt: sql`greatest(${missionNoteMarkTable.seenAt}, ${props.at.toISOString()}::timestamptz)`,
          },
        }),
    );
  }

  async find(props: {
    key: MissionNoteKey;
    ownerUserId: string;
  }): Promise<MissionNoteMarkRecord | null> {
    return this.database.inWorkspace(props.key.workspaceId, (tx) =>
      DrizzleMissionNoteMarkRepository.read(tx, props),
    );
  }

  private static async read(
    executor: DatabaseExecutor,
    props: { key: MissionNoteKey; ownerUserId: string },
  ): Promise<MissionNoteMarkRecord | null> {
    const { key } = props;
    const [resume] = await executor
      .select({ resumedAt: missionNoteResumeTable.resumedAt })
      .from(missionNoteResumeTable)
      .where(
        and(
          eq(missionNoteResumeTable.workspaceId, key.workspaceId),
          eq(missionNoteResumeTable.repository, key.repository),
          eq(missionNoteResumeTable.scopeKind, key.scopeKind),
          eq(missionNoteResumeTable.scopeId, key.scopeId),
        ),
      )
      .limit(1);
    const [seen] = await executor
      .select({ seenAt: missionNoteMarkTable.seenAt })
      .from(missionNoteMarkTable)
      .where(
        and(
          eq(missionNoteMarkTable.workspaceId, key.workspaceId),
          eq(missionNoteMarkTable.ownerUserId, props.ownerUserId),
          eq(missionNoteMarkTable.repository, key.repository),
          eq(missionNoteMarkTable.scopeKind, key.scopeKind),
          eq(missionNoteMarkTable.scopeId, key.scopeId),
        ),
      )
      .limit(1);
    return resume === undefined && seen === undefined
      ? null
      : {
          resumedAt: resume?.resumedAt ?? null,
          seenAt: seen?.seenAt ?? null,
        };
  }
}
