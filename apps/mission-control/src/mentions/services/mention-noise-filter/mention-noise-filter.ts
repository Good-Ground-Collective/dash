import type { Mention } from '@dash/integrations-core';
import type { DroppedMention } from '#src/mentions/contracts/mention-rule.ts';
import type { MentionRecipient } from '#src/mentions/contracts/mention-recipient.ts';
import { mentionRules } from '#src/mentions/definitions/mention-rules/mention-rules.ts';

/** What the noise rules made of a batch of mentions. */
export interface FilteredMentions {
  kept: Mention[];
  dropped: DroppedMention[];
}

/** Sorts mentions for one person into those worth a closer look and noise, before anything asks a model. */
export interface MentionNoiseFilter {
  apply(props: {
    mentions: readonly Mention[];
    recipient: Pick<MentionRecipient, 'handle'>;
    now: Date;
  }): FilteredMentions;
}

/** Drops a mention at the first rule that calls it noise, so each dropped mention names one reason. */
export class RuledMentionNoiseFilter implements MentionNoiseFilter {
  apply(props: {
    mentions: readonly Mention[];
    recipient: Pick<MentionRecipient, 'handle'>;
    now: Date;
  }): FilteredMentions {
    const kept: Mention[] = [];
    const dropped: DroppedMention[] = [];

    for (const mention of props.mentions) {
      const judgement = {
        mention,
        recipient: props.recipient,
        now: props.now,
      };
      const rule = mentionRules.find((candidate) => candidate.drops(judgement));
      if (rule === undefined) {
        kept.push(mention);
      } else {
        dropped.push({ mention, ruleId: rule.id });
      }
    }
    return { kept, dropped };
  }
}
