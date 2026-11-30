import { describe, expect, it } from 'vitest';
import { RobotSpriteGenerator } from '#lib/sprites/generators/robot-sprite-generator.ts';
import { NameSeed } from '#lib/sprites/name-seed.ts';

const names = ['rook', 'juno', 'atlas', 'pixel', 'a', 'Ünïcode agent', ''];
const generator = new RobotSpriteGenerator();

describe('RobotSpriteGenerator', () => {
  it('draws the same 14 by 14 sprite for the same seed', () => {
    for (const name of names) {
      const seed = NameSeed.of(name);
      const grid = generator.generate(seed);
      expect(grid.rows).toEqual(generator.generate(seed).rows);
      expect(grid.rows).toHaveLength(14);
      expect(grid.rows.every((row) => row.length === 14)).toBe(true);
    }
  });

  it('mirrors left to right and is never blank', () => {
    for (const name of names) {
      const grid = generator.generate(NameSeed.of(name));
      expect(grid.isMirrored()).toBe(true);
      expect(grid.count('body')).toBeGreaterThan(20);
    }
  });

  it('varies with the name', () => {
    const drawings = new Set(
      names.map((name) =>
        generator.generate(NameSeed.of(name)).pathFor('body'),
      ),
    );
    expect(drawings.size).toBeGreaterThan(3);
  });

  it('cuts eyes out of the head', () => {
    expect(
      generator.generate(NameSeed.of('rook')).count('eye'),
    ).toBeGreaterThan(0);
  });
});
