import type {
  AgentNeedsYouItem,
  NeedsYouItem,
} from '#lib/needs-you/needs-you-contracts.ts';

/** Tells the kinds of Needs you item apart for the code that shows them. */
export class NeedsYouItemKinds {
  /** An agent waiting on a person, the only kind that has a session. */
  static agent(item: NeedsYouItem): item is AgentNeedsYouItem {
    return item.kind === 'needs_input' || item.kind === 'stopped_responding';
  }
}
