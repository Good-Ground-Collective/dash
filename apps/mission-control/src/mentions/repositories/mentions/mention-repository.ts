import type { Mention } from '@dash/integrations-core';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { StoredMention } from '#src/mentions/contracts/stored-mention.ts';
import { mentionTable } from '#src/mentions/repositories/mentions/mentions-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleMentionRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface MentionRepository {
  /** Keeps each mention for the person once per provider and id. One already held is overwritten with the new text and moment when its text changed, as an edit does, and is no longer marked classified. The row is deleted instead (see `forget`) when a later version no longer names the person. Answers how many were new. */
  store(props: {
    userId: string;
    connectionId: string | null;
    mentions: readonly Mention[];
  }): Promise<number>;
  /** Deletes what the person holds under those ids, because a later version of each no longer names them. Answers the ids that were held and are gone. Whatever was built from those mentions can be closed too. */
  forget(props: {
    userId: string;
    provider: Mention['provider'];
    externalIds: readonly string[];
  }): Promise<string[]>;
  /** Who holds a stored mention under any of these provider ids, and under which id. */
  holders(props: {
    provider: Mention['provider'];
    externalIds: readonly string[];
  }): Promise<{ userId: string; externalId: string }[]>;
  /** What the person holds, newest first. */
  forUser(props: { userId: string }): Promise<StoredMention[]>;
}

export class DrizzleMentionRepository implements MentionRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleMentionRepositoryPropsSchema>) {
    this.database = drizzleMentionRepositoryPropsSchema.parse(props).database;
  }

  async store(props: {
    userId: string;
    connectionId: string | null;
    mentions: readonly Mention[];
  }): Promise<number> {
    if (props.mentions.length === 0) {
      return 0;
    }
    const latest = new Map(
      props.mentions.map((mention) => [
        `${mention.provider}\n${mention.externalId}`,
        mention,
      ]),
    );
    const written = await this.database.orm
      .insert(mentionTable)
      .values(
        [...latest.values()].map((mention) => ({
          userId: props.userId,
          connectionId: props.connectionId,
          provider: mention.provider,
          externalId: mention.externalId,
          url: mention.url,
          kind: mention.kind,
          authorHandle: mention.author.handle,
          authorName: mention.author.name,
          authorAccountType: mention.author.accountType,
          text: mention.text,
          subject: mention.subject,
          mentionedAt: new Date(mention.createdAt),
        })),
      )
      .onConflictDoUpdate({
        target: [
          mentionTable.userId,
          mentionTable.provider,
          mentionTable.externalId,
        ],
        set: {
          text: sql`excluded.text`,
          subject: sql`excluded.subject`,
          authorHandle: sql`excluded.author_handle`,
          authorName: sql`excluded.author_name`,
          authorAccountType: sql`excluded.author_account_type`,
          mentionedAt: sql`excluded.mentioned_at`,
          classifiedAt: null,
        },
        setWhere: sql`${mentionTable.text} is distinct from excluded.text`,
      })
      .returning({ inserted: sql<boolean>`(xmax = 0)` });
    return written.filter(({ inserted }) => inserted).length;
  }

  async forget(props: {
    userId: string;
    provider: Mention['provider'];
    externalIds: readonly string[];
  }): Promise<string[]> {
    if (props.externalIds.length === 0) {
      return [];
    }
    const removed = await this.database.orm
      .delete(mentionTable)
      .where(
        and(
          eq(mentionTable.userId, props.userId),
          eq(mentionTable.provider, props.provider),
          inArray(mentionTable.externalId, [...props.externalIds]),
        ),
      )
      .returning({ externalId: mentionTable.externalId });
    return removed.map(({ externalId }) => externalId);
  }

  async holders(props: {
    provider: Mention['provider'];
    externalIds: readonly string[];
  }): Promise<{ userId: string; externalId: string }[]> {
    if (props.externalIds.length === 0) {
      return [];
    }
    return this.database.orm
      .select({
        userId: mentionTable.userId,
        externalId: mentionTable.externalId,
      })
      .from(mentionTable)
      .where(
        and(
          eq(mentionTable.provider, props.provider),
          inArray(mentionTable.externalId, [...props.externalIds]),
        ),
      );
  }

  async forUser(props: { userId: string }): Promise<StoredMention[]> {
    const rows = await this.database.orm
      .select()
      .from(mentionTable)
      .where(eq(mentionTable.userId, props.userId))
      .orderBy(desc(mentionTable.mentionedAt), desc(mentionTable.id));
    return rows.map((row) => ({
      id: row.id,
      userId: row.userId,
      connectionId: row.connectionId,
      provider: row.provider,
      externalId: row.externalId,
      url: row.url,
      kind: row.kind,
      author: {
        handle: row.authorHandle,
        name: row.authorName,
        accountType: row.authorAccountType,
      },
      text: row.text,
      subject: row.subject,
      mentionedAt: row.mentionedAt,
      collectedAt: row.collectedAt,
      classifiedAt: row.classifiedAt,
    }));
  }
}
