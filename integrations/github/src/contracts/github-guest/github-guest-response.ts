import {
  type ActivityPullRequest,
  type ActivityRepository,
  type ActivityReview,
  activityMergeStateSchema,
  type CheckState,
  webUrlSchema,
} from '@dash/integrations-core';
import { z } from 'zod';

import { GithubAuthorKind } from '#src/contracts/github-author/github-author-kind.ts';
import { githubRestPersonSchema } from '#src/contracts/github-author/github-author-schemas.ts';

const loginSchema = z.object({ login: z.string().min(1) });

/** `Github-Authentication-Token-Expiration`, such as `2026-12-31 00:00:00 UTC`, read as an instant. */
export const githubTokenExpirationSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC$/u)
  .transform((value) =>
    new Date(value.replace(' ', 'T').replace(' UTC', 'Z')).toISOString(),
  );

export const githubGuestUserSchema = loginSchema;

export const githubGuestOrganizationSchema = z
  .object({
    id: z.number(),
    login: z.string().min(1),
    html_url: webUrlSchema,
  })
  .transform((organization) => ({
    id: organization.id,
    login: organization.login,
    url: organization.html_url,
  }));

/** The repositories of an organization as `GET /orgs/{org}/repos` lists them, with whether they are private or internal. */
export const githubGuestRepositoryListSchema = z.array(
  z
    .object({
      full_name: z.string().min(1),
      private: z.boolean(),
      visibility: z.string().optional(),
    })
    .transform((repository) => ({
      fullName: repository.full_name,
      public: !repository.private && repository.visibility !== 'internal',
    })),
);

export const githubGuestRepositorySchema = z
  .object({
    node_id: z.string().min(1),
    full_name: z.string().min(1),
    html_url: webUrlSchema,
    default_branch: z.string().min(1).nullable(),
    archived: z.boolean(),
  })
  .transform((repository): ActivityRepository => ({
    provider: 'github',
    externalId: repository.node_id,
    url: repository.html_url,
    fullName: repository.full_name,
    defaultBranch: repository.default_branch,
    archived: repository.archived,
  }));

/** `GET /orgs/{org}/repos`, a page of the organization's repositories as activity records. */
export const githubGuestOrganizationRepositoriesSchema = z.array(
  githubGuestRepositorySchema,
);

/** `GET /repos/{owner}/{repo}/branches/{branch}`: the commit the branch points at. */
export const githubGuestBranchSchema = z
  .object({ commit: z.object({ sha: z.string().min(1) }) })
  .transform((branch) => branch.commit.sha);

const searchItemSchema = z.object({
  node_id: z.string().min(1),
  number: z.int().positive(),
  title: z.string(),
  html_url: webUrlSchema,
  repository_url: z
    .string()
    .regex(/\/repos\/[^/]+\/[^/]+$/u)
    .transform((url) => url.split('/repos/')[1] ?? ''),
  user: githubRestPersonSchema.nullable(),
  assignees: z.array(loginSchema).default([]),
  updated_at: z.iso.datetime({ offset: true }),
});

/** `GET /search/issues`: what the person is involved in, with the full name of each item's repository. */
export const githubGuestSearchSchema = z
  .object({
    total_count: z.int().nonnegative(),
    items: z.array(searchItemSchema),
  })
  .transform((search) => ({
    totalCount: search.total_count,
    items: search.items.map((item) => ({
      nodeId: item.node_id,
      number: item.number,
      title: item.title,
      url: item.html_url,
      repository: item.repository_url,
      author: item.user?.login ?? null,
      authorAvatarUrl: item.user?.avatar_url ?? null,
      assignees: item.assignees.map(({ login }) => login),
      updatedAt: item.updated_at,
    })),
  }));

export type GithubGuestSearch = z.output<typeof githubGuestSearchSchema>;
export type GithubGuestSearchItem = GithubGuestSearch['items'][number];

const mergeableSchema = z
  .boolean()
  .nullable()
  .transform((mergeable): ActivityPullRequest['mergeable'] =>
    mergeable === null ? 'unknown' : mergeable ? 'mergeable' : 'conflicting',
  );

/** `GET /repos/{owner}/{repo}/pulls/{number}`: the pull request as an activity record, with the head commit its checks are read on. */
export const githubGuestPullSchema = z
  .object({
    node_id: z.string().min(1),
    number: z.int().positive(),
    title: z.string(),
    html_url: webUrlSchema,
    state: z.enum(['open', 'closed']),
    merged: z.boolean().default(false),
    merged_at: z.iso.datetime({ offset: true }).nullable().default(null),
    draft: z.boolean().default(false),
    mergeable: mergeableSchema,
    mergeable_state: activityMergeStateSchema.catch('unknown'),
    user: githubRestPersonSchema.nullable(),
    head: z.object({ ref: z.string().min(1), sha: z.string().min(1) }),
    base: z.object({ repo: githubGuestRepositorySchema }),
    additions: z.int().nonnegative(),
    deletions: z.int().nonnegative(),
    changed_files: z.int().nonnegative(),
    requested_reviewers: z.array(loginSchema).default([]),
    requested_teams: z.array(z.object({ slug: z.string().min(1) })).default([]),
    created_at: z.iso.datetime({ offset: true }),
    updated_at: z.iso.datetime({ offset: true }),
  })
  .transform((pull) => ({
    repository: pull.base.repo,
    headSha: pull.head.sha,
    pullRequest: (props: {
      checks: ActivityPullRequest['checks'];
      checksUnreadable: boolean;
      latestReviews: ActivityReview[];
    }): ActivityPullRequest => ({
      provider: 'github',
      externalId: pull.node_id,
      url: pull.html_url,
      repositoryId: pull.base.repo.externalId,
      number: pull.number,
      title: pull.title,
      author: pull.user?.login ?? null,
      authorAvatarUrl: pull.user?.avatar_url ?? null,
      authorIsBot: GithubAuthorKind.isBot({
        login: pull.user?.login,
        type: pull.user?.type,
      }),
      state: pull.merged ? 'merged' : pull.state,
      draft: pull.draft,
      mergeable: pull.mergeable,
      mergeState: pull.mergeable_state,
      reviewDecision: null,
      headRef: pull.head.ref,
      headSha: pull.head.sha,
      requestedReviewers: [
        ...pull.requested_reviewers.map(({ login }) => ({
          kind: 'user' as const,
          name: login,
        })),
        ...pull.requested_teams.map(({ slug }) => ({
          kind: 'team' as const,
          name: slug,
        })),
      ],
      checks: props.checks,
      checksUnreadable: props.checksUnreadable,
      size: {
        additions: pull.additions,
        deletions: pull.deletions,
        changedFiles: pull.changed_files,
      },
      latestReviews: props.latestReviews,
      closingIssues: [],
      mergedAt: pull.merged_at,
      createdAt: pull.created_at,
      updatedAt: pull.updated_at,
    }),
  }));

/** `GET /repos/{owner}/{repo}/actions/runs`, each run with its conclusion as GitHub names it, or null while it runs. */
export const githubGuestWorkflowRunsSchema = z
  .object({
    workflow_runs: z.array(
      z.object({
        node_id: z.string().min(1),
        workflow_id: z.int().positive(),
        name: z.string().min(1).nullable(),
        run_number: z.int().positive(),
        run_attempt: z.int().positive().default(1),
        head_branch: z.string().min(1).nullable(),
        head_sha: z.string().min(1),
        event: z.string().min(1),
        conclusion: z.string().nullable(),
        html_url: webUrlSchema,
        updated_at: z.iso.datetime({ offset: true }),
      }),
    ),
  })
  .transform((runs) =>
    runs.workflow_runs.map((run) => ({
      nodeId: run.node_id,
      workflowId: run.workflow_id,
      workflowName: run.name ?? 'Workflow',
      runNumber: run.run_number,
      runAttempt: run.run_attempt,
      branch: run.head_branch ?? 'unknown',
      headSha: run.head_sha,
      event: run.event,
      conclusion: run.conclusion,
      url: run.html_url,
      updatedAt: run.updated_at,
    })),
  );

export type GithubGuestRollup = {
  state: CheckState;
  success: number;
  failure: number;
  pending: number;
};
