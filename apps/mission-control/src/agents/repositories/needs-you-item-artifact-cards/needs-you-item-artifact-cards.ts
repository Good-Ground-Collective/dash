import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { ArtifactToLookAtNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouItemArtifactCardRows } from '#src/agents/repositories/needs-you-item-artifact-cards/needs-you-item-artifact-card-rows.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleNeedsYouItemArtifactCardsPropsSchema = z.object({
  database: z.custom<Database>(),
  thumbnailOrigin: z
    .url()
    .nullable()
    .default(null)
    .describe('Where artifact thumbnails are served from.'),
});

/** A card that closed, and the person it was for. */
export interface ArtifactCardClosing {
  userId: string;
  item: ArtifactToLookAtNeedsYouItem;
}

/** What a person's dismissing a card did: it `closed` now, was `already` closed, is not the person's, or does not exist. */
export type ArtifactCardDismissal =
  | { outcome: 'closed' | 'already'; item: ArtifactToLookAtNeedsYouItem }
  | { outcome: 'notYours' }
  | { outcome: 'notFound' };

/** The `artifact_to_look_at` cards: an artifact an agent made for a person without asking a question about it. An artifact has one card for good, whether it is open or closed. The cards are listed with every other item by `NeedsYouItemRepository.listOpen`. */
export interface NeedsYouItemArtifactCards {
  /** Opens the person's card for the artifact, and answers it. Answers `null` when the artifact has had a card before, open or closed, or has no accepted version. */
  raise(props: {
    artifactId: string;
    userId: string;
  }): Promise<ArtifactToLookAtNeedsYouItem | null>;
  /** Closes the open cards of the artifacts, and answers each with the person it was for. An artifact with no open card is left out. */
  closeForArtifacts(props: {
    artifactIds: string[];
  }): Promise<ArtifactCardClosing[]>;
  /** Closes the card for `userId` when it is theirs and open. Dismissing a card that is closed already answers it as it is. */
  dismiss(props: {
    id: string;
    userId: string;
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
  }): Promise<ArtifactToLookAtNeedsYouItem | null> {
    const [row] = await this.database.orm
      .insert(needsYouItemTable)
      .values({
        kind: 'artifact_to_look_at',
        ownerUserId: props.userId,
        artifactId: props.artifactId,
      })
      .onConflictDoNothing({ target: needsYouItemTable.artifactId })
      .returning();
    if (row === undefined) return null;

    const [item] = await this.itemsOf([row]);
    return item ?? null;
  }

  async closeForArtifacts(props: {
    artifactIds: string[];
  }): Promise<ArtifactCardClosing[]> {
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
      const userId = rows.find(({ id }) => id === item.id)?.ownerUserId;
      return userId === null || userId === undefined ? [] : [{ userId, item }];
    });
  }

  async dismiss(props: {
    id: string;
    userId: string;
  }): Promise<ArtifactCardDismissal> {
    const found = await this.find(props.id);
    if (found === undefined) return { outcome: 'notFound' };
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
