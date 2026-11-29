import { z } from 'zod';

/** How `@octokit/request` reports an HTTP error. */
export const githubErrorStatusSchema = z.object({ status: z.number() });
