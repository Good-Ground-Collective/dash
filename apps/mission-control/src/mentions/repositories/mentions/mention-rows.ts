import type { InferSelectModel } from 'drizzle-orm';

import type { StoredMention } from '#src/mentions/contracts/stored-mention.ts';
import type { mentionTable } from '#src/mentions/repositories/mentions/mentions-table.ts';

/** Stored mentions as `mention` rows, and back. */
export class MentionRows {
  static stored(row: InferSelectModel<typeof mentionTable>): StoredMention {
    return {
      id: row.id,
      userId: row.userId,
      workspaceId: row.workspaceId,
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
    };
  }
}
