import { robotParts } from '#lib/sprites/generators/robot-parts.ts';
import { SeededRandom } from '#lib/sprites/seeded-random.ts';
import type { SpriteGenerator } from '#lib/sprites/generators/sprite-generator.ts';
import { SpriteGrid } from '#lib/sprites/grid/sprite-grid.ts';
import { SpriteHalf } from '#lib/sprites/grid/sprite-half.ts';

/** Assembles a mirrored robot from a head, eyes, a mouth, an antenna, ear bolts and a body, each picked from the seed. */
export class RobotSpriteGenerator implements SpriteGenerator {
  generate(seed: number): SpriteGrid {
    const random = new SeededRandom(seed);
    const half = new SpriteHalf();

    half.stamp({ part: random.pick(robotParts.antennae), row: 0, column: 0 });
    half.stamp({ part: random.pick(robotParts.heads), row: 3, column: 2 });
    half.stamp({ part: random.pick(robotParts.eyes), row: 5, column: 2 });
    half.stamp({ part: random.pick(robotParts.mouths), row: 9, column: 2 });
    half.stamp({ part: random.pick(robotParts.earBolts), row: 6, column: 0 });
    half.stamp({ part: random.pick(robotParts.bodies), row: 12, column: 0 });

    return SpriteGrid.mirrored(half.rows);
  }
}
