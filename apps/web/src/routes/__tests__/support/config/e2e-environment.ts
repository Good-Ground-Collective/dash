import { z } from 'zod';

/** The environment the suite was started with, which each Playwright it starts inherits. */
export const e2eEnvironment = z
  .record(z.string(), z.string().optional())
  .parse({ ...process.env });
