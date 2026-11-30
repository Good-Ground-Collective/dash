import type { AgentNeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
import type { SpriteState } from '#lib/sprites/sprite-state.ts';

/** How an agent's sprite shows why it is in Needs you. */
export class NeedsYouSpriteState {
  static of(item: AgentNeedsYouItem): SpriteState {
    return item.kind === 'stopped_responding' ? 'lost' : 'needs-you';
  }
}
