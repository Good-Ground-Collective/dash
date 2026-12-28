import type { Mention } from '@dash/integrations-core';
import { and, desc, eq, inArray, lt, ne, sql } from 'drizzle-orm';
import { z } from 'zod';

import type { StoredMention } from '#src/mentions/contracts/stored-mention.ts';
import { MentionRows } from '#src/mentions/repositories/mentions/mention-rows.ts';
import { mentionTable } from '#src/mentions/repositories/mentions/mentions-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleMentionRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface MentionRepository {
  /** Keeps each mention for the person once per workspace, provider and id. One already held is overwritten with the new text and moment when its text changed, as an edit does, and is no longer marked classified. The row is deleted instead (see `forget`) when a later version no longer names the person. Answers how many were new. */
  store(props: {
    userId: string;
    workspaceId: string;
    connectionId: string | null;
    mentions: readonly Mention[];
  }): Promise<number>;
  /** Deletes what the person holds in the workspace under those ids, because a later version of each no longer names them. Answers the ids that were held and are gone. Whatever was built from those mentions can be closed too. */
  forget(props: {
    userId: string;
    workspaceId: string;
    provider: Mention['provider'];
    externalIds: readonly string[];
  }): Promise<string[]>;
  /** Who holds a mention stored in the workspace under any of these provider ids, and under which id. */
  holders(props: {
    workspaceId: string;
    provider: Mention['provider'];
    externalIds: readonly string[];
  }): Promise<{ userId: string; externalId: string }[]>;
  /** What the person holds in the workspace, newest first. */
  forUser(props: {
    userId: string;
    workspaceId: string;
  }): Promise<StoredMention[]>;
  /** The workspace's mention with this id, or `null` when it has none. */
  find(props: {
    workspaceId: string;
    id: string;
  }): Promise<StoredMention | null>;
  /** The mention the person holds in the workspace under the provider's id, or `null` when they hold none. */
  heldBy(props: {
    userId: string;
    workspaceId: string;
    provider: Mention['provider'];
    externalId: string;
  }): Promise<StoredMention | null>;
  /** The text of the latest earlier mention the person holds in the workspace on the same issue, pull request or ticket. It is not necessarily the previous comment in the thread, since comments that did not name the person are not stored, but it is the closest context there is. `null` when they hold none. */
  earlierOnSubject(props: {
    userId: string;
    workspaceId: string;
    subject: string;
    before: Date;
    excluding: string;
  }): Promise<string | null>;
  /** Marks the mention judged, but only while it still holds `text`, so an edit that landed while it was being judged is judged again. */
  markClassified(props: {
    workspaceId: string;
    id: string;
    text: string;
    at: Date;
  }): Promise<void>;
}

export class DrizzleMentionRepository implements MentionRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleMentionRepositoryPropsSchema>) {
    this.database = drizzleMentionRepositoryPropsSchema.parse(props).database;
  }

  async store(props: {
    userId: string;
    workspaceId: string;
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
    const written = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .insert(mentionTable)
        .values(
          [...latest.values()].map((mention) => ({
            userId: props.userId,
            workspaceId: props.workspaceId,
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
            mentionTable.workspaceId,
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
        .returning({ inserted: sql<boolean>`(xmax = 0)` }),
    );
    return written.filter(({ inserted }) => inserted).length;
  }

  async forget(props: {
    userId: string;
    workspaceId: string;
    provider: Mention['provider'];
    externalIds: readonly string[];
  }): Promise<string[]> {
    if (props.externalIds.length === 0) {
      return [];
    }
    const removed = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .delete(mentionTable)
        .where(
          and(
            eq(mentionTable.workspaceId, props.workspaceId),
            eq(mentionTable.userId, props.userId),
            eq(mentionTable.provider, props.provider),
            inArray(mentionTable.externalId, [...props.externalIds]),
          ),
        )
        .returning({ externalId: mentionTable.externalId }),
    );
    return removed.map(({ externalId }) => externalId);
  }

  async holders(props: {
    workspaceId: string;
    provider: Mention['provider'];
    externalIds: readonly string[];
  }): Promise<{ userId: string; externalId: string }[]> {
    if (props.externalIds.length === 0) {
      return [];
    }
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({
          userId: mentionTable.userId,
          externalId: mentionTable.externalId,
        })
        .from(mentionTable)
        .where(
          and(
            eq(mentionTable.workspaceId, props.workspaceId),
            eq(mentionTable.provider, props.provider),
            inArray(mentionTable.externalId, [...props.externalIds]),
          ),
        ),
    );
  }

  async find(props: {
    workspaceId: string;
    id: string;
  }): Promise<StoredMention | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx.select().from(mentionTable).where(eq(mentionTable.id, props.id)),
    );
    return row === undefined ? null : MentionRows.stored(row);
  }

  async heldBy(props: {
    userId: string;
    workspaceId: string;
    provider: Mention['provider'];
    externalId: string;
  }): Promise<StoredMention | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(mentionTable)
        .where(
          and(
            eq(mentionTable.workspaceId, props.workspaceId),
            eq(mentionTable.userId, props.userId),
            eq(mentionTable.provider, props.provider),
            eq(mentionTable.externalId, props.externalId),
          ),
        ),
    );
    return row === undefined ? null : MentionRows.stored(row);
  }

  async earlierOnSubject(props: {
    userId: string;
    workspaceId: string;
    subject: string;
    before: Date;
    excluding: string;
  }): Promise<string | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({ text: mentionTable.text })
        .from(mentionTable)
        .where(
          and(
            eq(mentionTable.workspaceId, props.workspaceId),
            eq(mentionTable.userId, props.userId),
            eq(mentionTable.subject, props.subject),
            lt(mentionTable.mentionedAt, props.before),
            ne(mentionTable.id, props.excluding),
          ),
        )
        .orderBy(desc(mentionTable.mentionedAt), desc(mentionTable.id))
        .limit(1),
    );
    return row?.text ?? null;
  }

  async markClassified(props: {
    workspaceId: string;
    id: string;
    text: string;
    at: Date;
  }): Promise<void> {
    await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .update(mentionTable)
        .set({ classifiedAt: props.at })
        .where(
          and(eq(mentionTable.id, props.id), eq(mentionTable.text, props.text)),
        ),
    );
  }

  async forUser(props: {
    userId: string;
    workspaceId: string;
  }): Promise<StoredMention[]> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(mentionTable)
        .where(
          and(
            eq(mentionTable.workspaceId, props.workspaceId),
            eq(mentionTable.userId, props.userId),
          ),
        )
        .orderBy(desc(mentionTable.mentionedAt), desc(mentionTable.id)),
    );
    return rows.map((row) => MentionRows.stored(row));
  }
}
