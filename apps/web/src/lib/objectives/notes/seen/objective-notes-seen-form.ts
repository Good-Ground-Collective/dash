import { z } from 'zod';

/** The seen form: the time Mission Control read the notes the owner was shown. */
export const objectiveNotesSeenFormSchema = z.object({
  readAt: z.iso.datetime({ offset: true }),
});
