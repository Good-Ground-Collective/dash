import { z } from 'zod';

export const spriteStates = ['working', 'idle', 'needs-you', 'lost'] as const;

/** What an agent's heartbeat says it is doing, as the sprite shows it. */
export const spriteStateSchema = z.enum(spriteStates);

export type SpriteState = z.infer<typeof spriteStateSchema>;
