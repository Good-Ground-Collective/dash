import type { SpriteGrid } from '#lib/sprites/grid/sprite-grid.ts';

/** Draws the sprite one family of agents shares, shaped by a seed taken from the agent's name. */
export interface SpriteGenerator {
  generate(seed: number): SpriteGrid;
}
