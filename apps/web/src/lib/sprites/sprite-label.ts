import { AgentWording } from '#lib/agents/agent-wording.ts';
import type { SpriteState } from '#lib/sprites/sprite-state.ts';

const stateWords = {
  working: 'working',
  idle: 'idle',
  'needs-you': 'needs you',
  lost: 'lost',
} satisfies Record<SpriteState, string>;

/** The name a screen reader gives a sprite, for example “Claude Code agent sprite for rook, needs you”. */
export class SpriteLabel {
  static of(props: {
    name: string;
    harness: string;
    state: SpriteState;
  }): string {
    const harness = AgentWording.harnessLabel(props.harness);
    return `${harness} agent sprite for ${props.name}, ${stateWords[props.state]}`;
  }
}
