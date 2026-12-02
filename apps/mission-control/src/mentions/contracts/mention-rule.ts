import type { Mention } from '@dash/integrations-core';

import type { MentionRecipient } from '#src/mentions/contracts/mention-recipient.ts';

/** What a rule judges: one mention, for one person, at one moment. */
export interface MentionJudgement {
  mention: Mention;
  recipient: Pick<MentionRecipient, 'handle'>;
  now: Date;
}

/**
 * A reason a mention is noise. A rule that drops a mention says so before anything decides
 * whether the mention is a question for the person.
 */
export interface MentionRule {
  /** Names the rule in logs and tests. */
  readonly id: string;
  /** What the rule drops, in the words a person would use. */
  readonly description: string;
  drops(judgement: MentionJudgement): boolean;
}

/** A mention a rule dropped, and the rule that did. */
export interface DroppedMention {
  mention: Mention;
  ruleId: string;
}
