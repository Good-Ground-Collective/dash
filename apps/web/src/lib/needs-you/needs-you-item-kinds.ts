import type {
  AgentNeedsYouItem,
  MentionNeedsYouItem,
  NeedsYouItem,
} from '#lib/needs-you/needs-you-contracts.ts';

/** Tells the kinds of Needs you item apart for the code that shows them. */
export class NeedsYouItemKinds {
  /** An agent waiting on a person, the only kind that has a session. */
  static agent(item: NeedsYouItem): item is AgentNeedsYouItem {
    return item.kind === 'needs_input' || item.kind === 'stopped_responding';
  }

  /** A mention of the person, the only kind a row offers Dismiss on. */
  static mention(item: NeedsYouItem): item is MentionNeedsYouItem {
    return item.kind === 'mention';
  }
}
