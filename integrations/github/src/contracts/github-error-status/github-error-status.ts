import { z } from 'zod';

/** How `@octokit/request` reports an HTTP error. */
export const githubErrorStatusSchema = z.object({ status: z.number() });

/** A 403 and the message GitHub gave for it. */
export const githubForbiddenSchema = z.object({
  status: z.literal(403),
  message: z.string(),
});
