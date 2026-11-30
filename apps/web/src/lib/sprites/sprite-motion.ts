import type { SpriteState } from '#lib/sprites/sprite-state.ts';

/** Whether a sprite moves: a working agent blinks and bobs, one that needs you pulses its ring, and nothing moves unless the surface asked for motion and the person hasn't asked for less. */
export class SpriteMotion {
  static isMoving(props: {
    state: SpriteState;
    animate: boolean;
    reducedMotion: boolean;
  }): boolean {
    const movesInThisState =
      props.state === 'working' || props.state === 'needs-you';
    return movesInThisState && props.animate && !props.reducedMotion;
  }
}
