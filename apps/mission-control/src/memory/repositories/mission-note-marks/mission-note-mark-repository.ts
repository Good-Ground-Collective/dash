import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { MissionNoteMarkRecord } from '#src/memory/contracts/mission-note-mark.ts';
import type { MissionNoteKey } from '#src/memory/contracts/mission-note.ts';
import { missionNoteMarkTable } from '#src/memory/repositories/mission-note-marks/mission-note-marks-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleMissionNoteMarkRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface MissionNoteMarkRepository {
  /** Records that the mission resumed over the scope at `at`, replacing an earlier resume. */
  recordResume(props: { key: MissionNoteKey; at: Date }): Promise<void>;
  /** Records that the owner saw the scope's notes at `at`; an earlier sighting is replaced only when `at` is later. */
  recordSeen(props: { key: MissionNoteKey; at: Date }): Promise<void>;
  /** What is recorded for the scope, or `null` when neither a resume nor a sighting is. */
  find(key: MissionNoteKey): Promise<MissionNoteMarkRecord | null>;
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
    await this.database.orm
      .insert(missionNoteMarkTable)
      .values({ ...props.key, resumedAt: props.at })
      .onConflictDoUpdate({
        target: DrizzleMissionNoteMarkRepository.target(),
        set: { resumedAt: props.at },
      });
  }

  async recordSeen(props: { key: MissionNoteKey; at: Date }): Promise<void> {
    await this.database.orm
      .insert(missionNoteMarkTable)
      .values({ ...props.key, seenAt: props.at })
      .onConflictDoUpdate({
        target: DrizzleMissionNoteMarkRepository.target(),
        set: {
          seenAt: sql`greatest(${missionNoteMarkTable.seenAt}, ${props.at.toISOString()}::timestamptz)`,
        },
      });
  }

  async find(key: MissionNoteKey): Promise<MissionNoteMarkRecord | null> {
    const [row] = await this.database.orm
      .select({
        resumedAt: missionNoteMarkTable.resumedAt,
        seenAt: missionNoteMarkTable.seenAt,
      })
      .from(missionNoteMarkTable)
      .where(
        and(
          eq(missionNoteMarkTable.ownerUserId, key.ownerUserId),
          eq(missionNoteMarkTable.repository, key.repository),
          eq(missionNoteMarkTable.scopeKind, key.scopeKind),
          eq(missionNoteMarkTable.scopeId, key.scopeId),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  private static target() {
    return [
      missionNoteMarkTable.ownerUserId,
      missionNoteMarkTable.repository,
      missionNoteMarkTable.scopeKind,
      missionNoteMarkTable.scopeId,
    ];
  }
}
