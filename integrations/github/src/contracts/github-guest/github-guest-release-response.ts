import { webUrlSchema } from '@dash/integrations-core';
import { z } from 'zod';

import { githubRestPersonSchema } from '#src/contracts/github-author/github-author-schemas.ts';

/** `GET /repos/{owner}/{repo}/releases`, newest created first, drafts included for a token that may see them. */
export const githubGuestReleasesSchema = z.array(
  z
    .object({
      node_id: z.string().min(1),
      name: z.string().nullable(),
      tag_name: z.string().min(1),
      html_url: webUrlSchema,
      draft: z.boolean(),
      prerelease: z.boolean(),
      created_at: z.iso.datetime({ offset: true }),
      published_at: z.iso.datetime({ offset: true }).nullable(),
      author: githubRestPersonSchema.nullable(),
    })
    .transform((release) => ({
      nodeId: release.node_id,
      name: release.name === null || release.name === '' ? null : release.name,
      tagName: release.tag_name,
      url: release.html_url,
      draft: release.draft,
      prerelease: release.prerelease,
      createdAt: release.created_at,
      publishedAt: release.published_at,
      author: release.author?.login ?? null,
      authorAvatarUrl: release.author?.avatar_url ?? null,
    })),
);

export type GithubGuestRelease = z.output<
  typeof githubGuestReleasesSchema
>[number];
