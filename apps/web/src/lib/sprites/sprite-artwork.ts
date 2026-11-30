import { z } from 'zod';
import { characterHueSchema } from '#lib/theme/character-hue.ts';
import { NameSeed } from '#lib/sprites/name-seed.ts';
import { SpriteFamilies } from '#lib/sprites/sprite-families.ts';
import type { SpriteFamily } from '#lib/sprites/sprite-family.ts';
import type { SpriteGrid } from '#lib/sprites/grid/sprite-grid.ts';
import { SpriteLabel } from '#lib/sprites/sprite-label.ts';
import { spriteStateSchema } from '#lib/sprites/sprite-state.ts';

export const spriteArtworkPropsSchema = z.object({
  name: z.string().describe('The agent, whose name decides its shape.'),
  harness: z
    .string()
    .describe('Decides the family: Claude Code robots, Codex invaders.'),
  hue: characterHueSchema,
  state: spriteStateSchema,
});

export type SpriteArtworkProps = z.input<typeof spriteArtworkPropsSchema>;

/** Everything needed to draw one agent: its family, its squares, the colours it takes from the theme and what it is called aloud. */
export class SpriteArtwork {
  readonly family: SpriteFamily;
  readonly grid: SpriteGrid;
  readonly label: string;
  readonly backgroundColour: string;
  readonly foregroundColour: string;

  constructor(props: SpriteArtworkProps) {
    const valid = spriteArtworkPropsSchema.parse(props);
    this.family = SpriteFamilies.forHarness(valid.harness);
    this.grid = SpriteFamilies.generator(this.family).generate(
      NameSeed.of(valid.name),
    );
    this.label = SpriteLabel.of(valid);
    this.backgroundColour = `var(--char-${valid.hue}-bg)`;
    this.foregroundColour = `var(--char-${valid.hue}-fg)`;
  }
}
