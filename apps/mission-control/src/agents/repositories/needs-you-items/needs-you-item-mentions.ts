import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { MentionNeedsYouItem } from '#src/agents/contracts/needs-you-item.ts';
import { NeedsYouItemRows } from '#src/agents/repositories/needs-you-items/needs-you-item-rows.ts';
import {
  needsYouItemTable,
  openMentionItem,
} from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleNeedsYouItemMentionsPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** A mention as Needs you shows it. */
export interface MentionItemSubject {
  provider: string;
  externalId: string;
  author: string;
  excerpt: string;
  url: string;
  subject: string;
  urgency: number;
}

/** What raising a mention did: the item as it now stands, and whether it is new or an open one that changed. */
export interface MentionItemChange {
  item: MentionNeedsYouItem;
  isNew: boolean;
}

/** The `mention` items: a mention judged to need a person, held open once per workspace, person and mention. They are listed with every other item by `NeedsYouItemRepository.listOpen`. */
export interface NeedsYouItemMentions {
  /** Opens the item in the workspace the mention was read in, or brings the person's open item for the mention there up to date when its excerpt, author, link, subject or urgency changed. Answers `null` when an open item already said the same. */
  raise(props: {
    userId: string;
    workspaceId: string;
    mention: MentionItemSubject;
  }): Promise<MentionItemChange | null>;
  /** Resolves the person's open item of the workspace for the provider's id, and answers it, or nothing when it had none. */
  resolve(props: {
    userId: string;
    workspaceId: string;
    provider: string;
    externalId: string;
  }): Promise<MentionNeedsYouItem[]>;
}

export class DrizzleNeedsYouItemMentions implements NeedsYouItemMentions {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleNeedsYouItemMentionsPropsSchema>) {
    this.database =
      drizzleNeedsYouItemMentionsPropsSchema.parse(props).database;
  }

  async raise(props: {
    userId: string;
    workspaceId: string;
    mention: MentionItemSubject;
  }): Promise<MentionItemChange | null> {
    const { mention } = props;
    const fields = {
      mentionAuthor: mention.author,
      mentionExcerpt: mention.excerpt,
      mentionUrl: mention.url,
      mentionSubject: mention.subject,
      mentionUrgency: mention.urgency,
    };
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .insert(needsYouItemTable)
        .values({
          kind: 'mention',
          workspaceId: props.workspaceId,
          ownerUserId: props.userId,
          mentionProvider: mention.provider,
          mentionExternalId: mention.externalId,
          ...fields,
        })
        .onConflictDoUpdate({
          target: [
            needsYouItemTable.workspaceId,
            needsYouItemTable.ownerUserId,
            needsYouItemTable.mentionProvider,
            needsYouItemTable.mentionExternalId,
          ],
          targetWhere: openMentionItem,
          set: fields,
          setWhere: sql`(${needsYouItemTable.mentionAuthor}, ${needsYouItemTable.mentionExcerpt}, ${needsYouItemTable.mentionUrl}, ${needsYouItemTable.mentionSubject}, ${needsYouItemTable.mentionUrgency}) is distinct from (excluded.mention_author, excluded.mention_excerpt, excluded.mention_url, excluded.mention_subject, excluded.mention_urgency)`,
        })
        .returning({
          ...getTableColumns(needsYouItemTable),
          isNew: sql<boolean>`(xmax = 0)`.as('is_new'),
        }),
    );
    if (row === undefined) return null;

    const { isNew, ...columns } = row;
    return { item: NeedsYouItemRows.mentionItem(columns), isNew };
  }

  async resolve(props: {
    userId: string;
    workspaceId: string;
    provider: string;
    externalId: string;
  }): Promise<MentionNeedsYouItem[]> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .update(needsYouItemTable)
        .set({ resolvedAt: sql`now()` })
        .where(
          and(
            openMentionItem,
            eq(needsYouItemTable.workspaceId, props.workspaceId),
            eq(needsYouItemTable.ownerUserId, props.userId),
            eq(needsYouItemTable.mentionProvider, props.provider),
            eq(needsYouItemTable.mentionExternalId, props.externalId),
          ),
        )
        .returning(),
    );
    return rows.map((row) => NeedsYouItemRows.mentionItem(row));
  }
}
