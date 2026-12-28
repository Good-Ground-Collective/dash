import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import type {
  MissionNoteFields,
  MissionNoteRecord,
} from '#src/memory/contracts/mission-note.ts';
import { MissionNoteRows } from '#src/memory/repositories/mission-notes/mission-note-rows.ts';
import { missionNoteTable } from '#src/memory/repositories/mission-notes/mission-notes-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleMissionNoteMemberChangesPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** The changes a member makes to a note of their workspace: editing its fields and deleting it. */
export class DrizzleMissionNoteMemberChanges {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleMissionNoteMemberChangesPropsSchema>,
  ) {
    this.database =
      drizzleMissionNoteMemberChangesPropsSchema.parse(props).database;
  }

  async edit(props: {
    workspaceId: string;
    id: string;
    fields: MissionNoteFields;
    editedAt: Date;
  }): Promise<MissionNoteRecord | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .update(missionNoteTable)
        .set({
          fields: sql`${missionNoteTable.fields} || ${JSON.stringify(props.fields)}::jsonb`,
          editedAt: props.editedAt,
        })
        .where(
          and(
            eq(missionNoteTable.workspaceId, props.workspaceId),
            eq(missionNoteTable.id, props.id),
          ),
        )
        .returning(),
    );
    return row === undefined ? null : MissionNoteRows.record(row);
  }

  async delete(props: { workspaceId: string; id: string }): Promise<boolean> {
    return this.database.inWorkspace(props.workspaceId, async (transaction) => {
      const [note] = await transaction
        .select({ replacedBy: missionNoteTable.replacedBy })
        .from(missionNoteTable)
        .where(
          and(
            eq(missionNoteTable.workspaceId, props.workspaceId),
            eq(missionNoteTable.id, props.id),
          ),
        )
        .limit(1);
      if (note === undefined) {
        return false;
      }

      if (note.replacedBy !== null) {
        await transaction
          .update(missionNoteTable)
          .set({ replacedBy: note.replacedBy })
          .where(eq(missionNoteTable.replacedBy, props.id));
      }
      await transaction
        .delete(missionNoteTable)
        .where(eq(missionNoteTable.id, props.id));
      return true;
    });
  }
}
