import { z } from 'zod';

/** A US dollar amount or price written as a plain decimal in an environment variable, read as a number. */
export const usdSchema = z
  .string()
  .regex(/^\d+(\.\d+)?$/u, 'Expected a decimal number such as 0.10')
  .transform(Number);
