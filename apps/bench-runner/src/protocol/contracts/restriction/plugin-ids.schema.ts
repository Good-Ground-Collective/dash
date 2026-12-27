import { z } from 'zod';

/** Plugins as a `start` line names them, each as name@marketplace. */
export const pluginIdsSchema = z
  .array(z.string().regex(/^[^@\s]+@[^@\s]+$/))
  .max(50);
