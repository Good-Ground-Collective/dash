import type { MentionedHandle } from '@dash/integrations-core';

import type { MentionJudgement } from '#src/mentions/contracts/mention-rule.ts';

/** Reads a mention for the one person it is being judged for. */
export class RecipientMentions {
  /** The places the text names the person themselves, as opposed to anyone else it names. */
  static of(judgement: MentionJudgement): MentionedHandle[] {
    const handle = judgement.recipient.handle.toLowerCase();
    return judgement.mention.mentions.filter(
      (named) => named.handle.toLowerCase() === handle,
    );
  }
}
