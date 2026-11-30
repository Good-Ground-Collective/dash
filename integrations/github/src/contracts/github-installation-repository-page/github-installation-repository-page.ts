import { z } from 'zod';

export const githubInstallationRepositoryPageSchema = z
  .object({
    total_count: z.number(),
    repositories: z.array(
      z
        .object({
          full_name: z.string(),
          archived: z.boolean(),
          pushed_at: z.iso.datetime({ offset: true }).nullable(),
        })
        .transform((repository) => ({
          fullName: repository.full_name,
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
