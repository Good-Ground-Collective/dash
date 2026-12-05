import type { NeedsYouAsk } from '#lib/needs-you/needs-you-ask-contracts.ts';
import type {
  AgentNeedsYouItem,
  MentionNeedsYouItem,
  NeedsYouItem,
} from '#lib/needs-you/needs-you-contracts.ts';

/** An agent item whose `ask` is present and still open to an answer. */
export type AnswerableNeedsYouItem = AgentNeedsYouItem & { ask: NeedsYouAsk };

/** Tells the kinds of Needs you item apart for the code that shows them. */
export class NeedsYouItemKinds {
  /** An agent waiting on a person, the only kind that has a session. */
  static agent(item: NeedsYouItem): item is AgentNeedsYouItem {
    return item.kind === 'needs_input' || item.kind === 'stopped_responding';
  }

  /** An agent whose structured question is still open to an answer. */
  static answerable(item: NeedsYouItem): item is AnswerableNeedsYouItem {
    return (
      NeedsYouItemKinds.agent(item) &&
      item.ask !== undefined &&
      item.ask !== null &&
      item.ask.answerable
    );
  }

  /** A mention of the person, the only kind a row offers Dismiss on. */
  static mention(item: NeedsYouItem): item is MentionNeedsYouItem {
    return item.kind === 'mention';
  }
}
