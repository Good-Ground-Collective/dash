import { z } from 'zod';

/** Repositories GitHub returns per page of `GET /installation/repositories`, its maximum. */
export const githubInstallationRepositoryPageSize = 100;

/** One page of `GET /installation/repositories`, the single reading of that response. */
export const githubInstallationRepositoryPageSchema = z
  .object({
    total_count: z.number(),
    repositories: z.array(
      z
        .object({
          id: z.number(),
          full_name: z.string(),
          html_url: z.url(),
          default_branch: z.string(),
          archived: z.boolean(),
          pushed_at: z.iso.datetime({ offset: true }).nullable(),
        })
        .transform((repository) => ({
          id: repository.id,
          fullName: repository.full_name,
          htmlUrl: repository.html_url,
          defaultBranch: repository.default_branch,
          archived: repository.archived,
          pushedAt: repository.pushed_at,
        })),
    ),
  })
  .transform((page) => ({
    totalCount: page.total_count,
    repositories: page.repositories,
  }));

export type GithubInstallationRepositoryPage = z.infer<
  typeof githubInstallationRepositoryPageSchema
>;
