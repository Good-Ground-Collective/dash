import { z } from 'zod';

/** The status of a refused request, and the headers GitHub answered it with, as `@octokit/request` rejects with them. */
export const githubFailureStatusSchema = z.object({
  status: z.number(),
  response: z.object({ headers: z.record(z.string(), z.unknown()) }).optional(),
});

export type GithubFailureStatus = z.infer<typeof githubFailureStatusSchema>;
