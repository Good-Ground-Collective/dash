import { describe, expect, it } from 'vitest';
import { SpriteMotion } from '#lib/sprites/sprite-motion.ts';
import { spriteStates } from '#lib/sprites/sprite-state.ts';

describe('SpriteMotion', () => {
  it('moves a working agent and an agent that needs you, only when animated and not reduced', () => {
    for (const state of ['working', 'needs-you'] as const) {
      expect(
        SpriteMotion.isMoving({ state, animate: true, reducedMotion: false }),
      ).toBe(true);
      expect(
        SpriteMotion.isMoving({ state, animate: false, reducedMotion: false }),
      ).toBe(false);
      expect(
        SpriteMotion.isMoving({ state, animate: true, reducedMotion: true }),
      ).toBe(false);
      expect(
        SpriteMotion.isMoving({ state, animate: false, reducedMotion: true }),
      ).toBe(false);
    }
  });

  it('never moves an idle or lost agent', () => {
    for (const state of spriteStates.filter(
      (candidate) => candidate === 'idle' || candidate === 'lost',
    )) {
      expect(
        SpriteMotion.isMoving({ state, animate: true, reducedMotion: false }),
      ).toBe(false);
    }
  });
});
