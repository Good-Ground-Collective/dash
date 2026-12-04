import { z } from 'zod';

/** The head commit of `GET /repos/{owner}/{repo}/pulls/{pull_number}`, which is all the diff reads of it. */
export const githubPullHeadSchema = z
  .object({ head: z.object({ sha: z.string().min(1) }) })
  .transform((pull) => pull.head.sha);
