import { describe, expect, it } from 'vitest';
import { InvaderSpriteGenerator } from '#lib/sprites/generators/invader-sprite-generator.ts';
import { RobotSpriteGenerator } from '#lib/sprites/generators/robot-sprite-generator.ts';
import { SpriteFamilies } from '#lib/sprites/sprite-families.ts';

describe('SpriteFamilies', () => {
  it('draws Claude Code as robots, Codex as invaders and anything else as robots', () => {
    expect(SpriteFamilies.forHarness('claude-code')).toBe('robot');
    expect(SpriteFamilies.forHarness('codex')).toBe('invader');
    expect(SpriteFamilies.forHarness('example-harness.cli')).toBe('robot');
  });

  it('hands each family its own generator', () => {
    expect(SpriteFamilies.generator('robot')).toBeInstanceOf(
      RobotSpriteGenerator,
    );
    expect(SpriteFamilies.generator('invader')).toBeInstanceOf(
      InvaderSpriteGenerator,
    );
  });
});
