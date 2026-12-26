import { z } from 'zod';

/** A person as Mission Control names them. `null` when it names nobody, or when it doesn’t send the field. */
export const personNameSchema = z
  .object({ userId: z.string(), name: z.string() })
  .nullable()
  .default(null);

export type PersonName = z.infer<typeof personNameSchema>;
