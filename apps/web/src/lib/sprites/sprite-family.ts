import { z } from 'zod';

/** The kind of creature an agent is drawn as. */
export const spriteFamilySchema = z.enum(['robot', 'invader']);

export type SpriteFamily = z.infer<typeof spriteFamilySchema>;
