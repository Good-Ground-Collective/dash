import { InvaderSpriteGenerator } from '#lib/sprites/generators/invader-sprite-generator.ts';
import { RobotSpriteGenerator } from '#lib/sprites/generators/robot-sprite-generator.ts';
import type { SpriteFamily } from '#lib/sprites/sprite-family.ts';
import type { SpriteGenerator } from '#lib/sprites/generators/sprite-generator.ts';

const generators = {
  robot: new RobotSpriteGenerator(),
  invader: new InvaderSpriteGenerator(),
} satisfies Record<SpriteFamily, SpriteGenerator>;

/** Which creature each harness draws: Claude Code agents are robots, Codex agents are invaders, and any other harness falls back to robots. */
export class SpriteFamilies {
  static forHarness(harness: string): SpriteFamily {
    return harness === 'codex' ? 'invader' : 'robot';
  }

  static generator(family: SpriteFamily): SpriteGenerator {
    return generators[family];
  }
}
