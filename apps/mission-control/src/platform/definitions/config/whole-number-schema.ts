import { z } from 'zod';

/** A positive whole number written in an environment variable, read as a number. */
export const wholeNumberSchema = z
  .string()
  .regex(/^\d+$/u, 'Expected a positive whole number')
  .transform(Number)
  .pipe(z.number().int().positive());
