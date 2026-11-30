import { z } from 'zod';

/** What one square of a sprite shows: nothing, the body, an eye, or a mouth. Eyes and mouths are drawn in the tile colour, cut out of the body. */
export const spriteCellSchema = z.enum(['empty', 'body', 'eye', 'mouth']);

export type SpriteCell = z.infer<typeof spriteCellSchema>;
