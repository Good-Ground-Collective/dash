import { z } from 'zod';

/** One page of `GET /repos/{owner}/{repo}/pulls/{pull_number}/files`. GitHub sends no `patch` for a binary file or one too large to show. */
export const githubPullFilesSchema = z
  .array(
    z.object({
      filename: z.string().min(1),
      status: z.enum([
        'added',
        'removed',
        'modified',
        'renamed',
        'copied',
        'changed',
        'unchanged',
      ]),
      additions: z.int().nonnegative(),
      deletions: z.int().nonnegative(),
      patch: z.string().optional(),
      previous_filename: z.string().min(1).optional(),
    }),
  )
  .transform((files) =>
    files.map((file) => ({
      path: file.filename,
      previousPath: file.previous_filename ?? null,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      patch: file.patch === undefined || file.patch === '' ? null : file.patch,
    })),
  );

export type GithubPullFile = z.output<typeof githubPullFilesSchema>[number];
