import { z } from 'zod';

/** The fields of a `needs-you.resolved` event's data that clearing a notification reads. A field of the wrong type reads as absent. */
export const needsYouResolvedDataSchema = z.object({
  id: z
    .string()
    .nullish()
    .catch(null)
    .describe('The id of the item, which is the collapse id of its push'),
  kind: z
    .string()
    .nullish()
    .catch(null)
    .describe('The item kind, which decides whether it was ever pushed'),
});

export type NeedsYouResolvedData = z.infer<typeof needsYouResolvedDataSchema>;
