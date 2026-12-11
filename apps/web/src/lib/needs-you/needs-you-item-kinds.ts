import type { NeedsYouAsk } from '#lib/needs-you/needs-you-ask-contracts.ts';
import type {
  AgentNeedsYouItem,
  MentionNeedsYouItem,
  NeedsYouItem,
} from '#lib/needs-you/needs-you-contracts.ts';

/** One open question and the agent item that carries it, which is one card in the question stack. `ask.questionId` is what an answer names. */
export interface OpenQuestion {
  item: AgentNeedsYouItem;
  ask: NeedsYouAsk;
}

/** Tells the kinds of Needs you item apart for the code that shows them. */
export class NeedsYouItemKinds {
  /** An agent waiting on a person, the only kind that has a session. */
  static agent(item: NeedsYouItem): item is AgentNeedsYouItem {
    return item.kind === 'needs_input' || item.kind === 'stopped_responding';
  }

  /** The questions an agent item has open to an answer, newest first. Nothing for any other item. */
  static openQuestions(item: NeedsYouItem): OpenQuestion[] {
    if (!NeedsYouItemKinds.agent(item)) return [];
    return (item.asks ?? []).map((ask) => ({ item, ask }));
  }

  /** A request an agent is waiting on that no mailbox question carries, such as a permission prompt. It can be cleared from Needs you without an answer, which the row offers as Dismiss. */
  static request(item: NeedsYouItem): item is AgentNeedsYouItem {
    return (
      item.kind === 'needs_input' &&
      NeedsYouItemKinds.openQuestions(item).length === 0
    );
  }

  /** A mention of the person, the only kind a row offers Dismiss on. */
  static mention(item: NeedsYouItem): item is MentionNeedsYouItem {
    return item.kind === 'mention';
  }
}
