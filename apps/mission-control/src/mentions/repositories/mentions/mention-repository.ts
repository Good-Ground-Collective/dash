import type { Mention } from '@dash/integrations-core';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';

import type { StoredMention } from '#src/mentions/contracts/stored-mention.ts';
import { mentionTable } from '#src/mentions/repositories/mentions/mentions-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleMentionRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface MentionRepository {
  /** Keeps each mention for the person unless they already hold one with the same provider and id. Answers how many were new. */
  store(props: {
    userId: string;
    connectionId: string | null;
    mentions: readonly Mention[];
  }): Promise<number>;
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
    const inserted = await this.database.orm
      .insert(mentionTable)
      .values(
        props.mentions.map((mention) => ({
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
      .onConflictDoNothing()
      .returning({ id: mentionTable.id });
    return inserted.length;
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
    }));
  }
}
