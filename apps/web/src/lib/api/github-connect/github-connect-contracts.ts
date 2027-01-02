import { z } from 'zod';

/** The parts of `GET /integrations/github/connect` a mission's defaults and a repository picker are read from. */
export const githubConnectStatusSchema = z.object({
  account: z
    .object({ login: z.string().min(1) })
    .nullable()
    .describe('The GitHub account the person linked, or null before they did.'),
  connections: z.array(
    z.object({
      repositories: z.array(
        z.object({
          fullName: z.string(),
          defaultBranch: z.string().min(1),
          archived: z.boolean().default(false),
        }),
      ),
      suspended: z.boolean().default(false),
    }),
  ),
});

export type GithubConnectStatus = z.infer<typeof githubConnectStatusSchema>;
