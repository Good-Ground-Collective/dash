import { z } from 'zod';

/** A person, as someone else is told who did something. */
export const personNameSchema = z.object({
  userId: z.uuid(),
  name: z.string(),
});

export type PersonName = z.infer<typeof personNameSchema>;
