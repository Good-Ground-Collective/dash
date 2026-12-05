import { z } from 'zod';

/** `GET` and `PUT /api/people/me/presence` on Mission Control, and the data of the `presence.updated` live event. */
export const presenceSchema = z.object({
  away: z.boolean().describe('Whether the person has turned on I’m away.'),
  updatedAt: z.iso
    .datetime({ offset: true })
    .nullable()
    .describe('When the person last switched it. Null while they never have.'),
});

export type Presence = z.infer<typeof presenceSchema>;
