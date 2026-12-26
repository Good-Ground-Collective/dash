import { z } from 'zod';

/** A person as Mission Control names them. */
export const personNameSchema = z.object({
  userId: z.string(),
  name: z.string(),
});

/** Who answered, `null` when Mission Control names nobody or doesn’t send the field. */
export const answererSchema = personNameSchema.nullable().default(null);

export type PersonName = z.infer<typeof personNameSchema>;
