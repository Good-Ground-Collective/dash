import type { Mention } from '@dash/integrations-core';

/** A mention kept for one person in the workspace whose connection read it, as it was written. The text is kept whole, with lines quoted from earlier messages starting with `>`. */
export interface StoredMention {
  id: string;
  userId: string;
  workspaceId: string;
  connectionId: string | null;
  provider: Mention['provider'];
  externalId: Mention['externalId'];
  url: Mention['url'];
  kind: Mention['kind'];
  author: Mention['author'];
  text: Mention['text'];
  subject: Mention['subject'];
  mentionedAt: Date;
  collectedAt: Date;
  classifiedAt: Date | null;
}
