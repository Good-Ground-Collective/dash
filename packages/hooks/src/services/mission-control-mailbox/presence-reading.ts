import { z } from 'zod';

export const presenceSchema = z.object({
  away: z.boolean(),
  updatedAt: z.string().nullable(),
});

export type PresenceState = z.infer<typeof presenceSchema>;

/** The owner's "I'm away" flag with the `ETag` to send back, so an unchanged flag costs a 304; or `unchanged`. */
export type PresenceReading =
  | {
      status: 'changed';
      away: boolean;
      updatedAt: string | null;
      etag: string | undefined;
    }
  | { status: 'unchanged' };
