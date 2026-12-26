import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { ArtifactToLookAtNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import type {
  ArtifactCardChange,
  ArtifactCardDismissal,
} from '#src/agents/repositories/needs-you-item-artifact-cards/needs-you-item-artifact-card-results.ts';
import { NeedsYouItemArtifactCardRows } from '#src/agents/repositories/needs-you-item-artifact-cards/needs-you-item-artifact-card-rows.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleNeedsYouItemArtifactCardsPropsSchema = z.object({
  database: z.custom<Database>(),
  thumbnailOrigin: z
    .url()
    .nullable()
    .default(null)
    .describe('Where artifact thumbnails are served from.'),
});

/** The `artifact_to_look_at` cards: an artifact an agent made for a person without asking a question about it. An artifact has one card for good, whether it is open or closed. The cards are listed with every other item by `NeedsYouItemRepository.listOpen`. */
export interface NeedsYouItemArtifactCards {
  /** Opens the person's card for the artifact in the artifact's workspace, and answers it. Answers `null` when the artifact has had a card before, open or closed, or has no accepted version. */
  raise(props: {
    artifactId: string;
    userId: string;
  }): Promise<ArtifactCardChange | null>;
  /** Closes the open cards of the artifacts, and answers each with the person it was for. An artifact with no open card is left out. */
  closeForArtifacts(props: {
    artifactIds: string[];
  }): Promise<ArtifactCardChange[]>;
  /** Closes the workspace's card for `userId` when it is theirs and open. Dismissing a card that is closed already answers it as it is. */
  dismiss(props: {
    id: string;
    userId: string;
    workspaceId: string;
  }): Promise<ArtifactCardDismissal>;
}

export class DrizzleNeedsYouItemArtifactCards implements NeedsYouItemArtifactCards {
  private readonly database: Database;
  private readonly thumbnailOrigin: string | null;

  constructor(
    props: z.input<typeof drizzleNeedsYouItemArtifactCardsPropsSchema>,
  ) {
    const parsed = drizzleNeedsYouItemArtifactCardsPropsSchema.parse(props);
    this.database = parsed.database;
    this.thumbnailOrigin = parsed.thumbnailOrigin;
  }

  async raise(props: {
    artifactId: string;
    userId: string;
  }): Promise<ArtifactCardChange | null> {
    const [row] = await this.database.orm
      .insert(needsYouItemTable)
      .values({
        kind: 'artifact_to_look_at',
        workspaceId: sql`(select ${artifactTable.workspaceId} from ${artifactTable} where ${artifactTable.id} = ${props.artifactId})`,
        ownerUserId: props.userId,
        artifactId: props.artifactId,
      })
      .onConflictDoNothing({ target: needsYouItemTable.artifactId })
      .returning();
    if (row === undefined) return null;

    const [item] = await this.itemsOf([row]);
    return item === undefined
      ? null
      : { userId: props.userId, workspaceId: row.workspaceId, item };
  }

  async closeForArtifacts(props: {
    artifactIds: string[];
  }): Promise<ArtifactCardChange[]> {
    if (props.artifactIds.length === 0) {
      return [];
    }
    const rows = await this.database.orm
      .update(needsYouItemTable)
      .set({ resolvedAt: sql`now()` })
      .where(
        and(
          eq(needsYouItemTable.kind, 'artifact_to_look_at'),
          isNull(needsYouItemTable.resolvedAt),
          inArray(needsYouItemTable.artifactId, props.artifactIds),
        ),
      )
      .returning();

    const items = await this.itemsOf(rows);
    return items.flatMap((item) => {
      const row = rows.find(({ id }) => id === item.id);
      const userId = row?.ownerUserId;
      return row === undefined || userId === null || userId === undefined
        ? []
        : [{ userId, workspaceId: row.workspaceId, item }];
    });
  }

  async dismiss(props: {
    id: string;
    userId: string;
    workspaceId: string;
  }): Promise<ArtifactCardDismissal> {
    const found = await this.find(props.id);
    if (found?.workspaceId !== props.workspaceId)
      return { outcome: 'notFound' };
    if (found.ownerUserId !== props.userId) return { outcome: 'notYours' };

    const [closed] = await this.database.orm
      .update(needsYouItemTable)
      .set({ resolvedAt: sql`now()` })
      .where(
        and(
          eq(needsYouItemTable.id, props.id),
          isNull(needsYouItemTable.resolvedAt),
        ),
      )
      .returning();
    const row = closed ?? (await this.find(props.id));
    const [item] = row === undefined ? [] : await this.itemsOf([row]);
    if (item === undefined) return { outcome: 'notFound' };

    return { outcome: closed === undefined ? 'already' : 'closed', item };
  }

  private async find(id: string) {
    const [row] = await this.database.orm
      .select()
      .from(needsYouItemTable)
      .where(
        and(
          eq(needsYouItemTable.id, id),
          eq(needsYouItemTable.kind, 'artifact_to_look_at'),
        ),
      );
    return row;
  }

  private async itemsOf(
    rows: (typeof needsYouItemTable.$inferSelect)[],
  ): Promise<ArtifactToLookAtNeedsYouItem[]> {
    return NeedsYouItemArtifactCardRows.itemsOf({
      executor: this.database.orm,
      rows,
      thumbnailOrigin: this.thumbnailOrigin,
    });
  }
}
