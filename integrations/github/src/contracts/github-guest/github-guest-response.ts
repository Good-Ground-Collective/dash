import {
  type ActivityCheck,
  type ActivityCheckState,
  type ActivityPullRequest,
  type ActivityRepository,
  type ActivityReview,
  activityMergeStateSchema,
  activityReviewSchema,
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

/** `GET /repos/{owner}/{repo}/pulls/{number}`: the open pull request as an activity record, with the head commit its checks are read on. */
export const githubGuestPullSchema = z
  .object({
    node_id: z.string().min(1),
    number: z.int().positive(),
    title: z.string(),
    html_url: webUrlSchema,
    state: z.enum(['open', 'closed']),
    merged: z.boolean().default(false),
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
      size: {
        additions: pull.additions,
        deletions: pull.deletions,
        changedFiles: pull.changed_files,
      },
      latestReviews: props.latestReviews,
      closingIssues: [],
      mergedAt: null,
      createdAt: pull.created_at,
      updatedAt: pull.updated_at,
    }),
  }));

/**
 * `GET /repos/{owner}/{repo}/pulls/{number}/reviews`, oldest first: every submitted review.
 * Pending reviews have no `submitted_at` and are dropped, and a deleted reviewer reads as `ghost`.
 */
export const githubGuestReviewsSchema = z
  .array(
    z.object({
      user: loginSchema.extend({ type: z.string().optional() }).nullable(),
      state: z.string(),
      commit_id: z.string().min(1).nullable(),
      submitted_at: z.iso.datetime({ offset: true }).nullish(),
    }),
  )
  .transform((reviews): ActivityReview[] =>
    reviews.flatMap((review) => {
      const parsed = activityReviewSchema.safeParse({
        login: review.user?.login ?? 'ghost',
        bot: review.user?.type === 'Bot',
        state: review.state,
        commitSha: review.commit_id,
        submittedAt: review.submitted_at ?? undefined,
      });
      return parsed.success ? [parsed.data] : [];
    }),
  );

const settledCheckStates = new Map<string, ActivityCheckState>([
  ['success', 'success'],
  ['neutral', 'neutral'],
  ['skipped', 'skipped'],
]);

/** A check run's conclusion as a state: anything that isn't a pass or a skip counts as a failure, and a run with no conclusion yet is pending. */
const checkRunStateSchema = z
  .object({
    status: z.string(),
    conclusion: z.string().nullable(),
  })
  .transform(({ status, conclusion }): ActivityCheckState =>
    status !== 'completed' || conclusion === null
      ? 'pending'
      : (settledCheckStates.get(conclusion) ?? 'failure'),
  );

/** `GET /repos/{owner}/{repo}/commits/{sha}/check-runs`. */
export const githubGuestCheckRunsSchema = z
  .object({
    check_runs: z.array(
      z
        .object({
          name: z.string().min(1),
          status: z.string(),
          conclusion: z.string().nullable(),
          html_url: webUrlSchema.nullable().catch(null),
          app: z.object({ slug: z.string().min(1) }).nullable(),
          output: z
            .object({ summary: z.string().nullable() })
            .nullable()
            .default(null),
        })
        .transform((run) => ({
          name: run.name,
          kind: 'check_run' as const,
          app: run.app?.slug ?? null,
          state: checkRunStateSchema.parse(run),
          url: run.html_url,
          description: run.output?.summary ?? null,
        })),
    ),
  })
  .transform((runs) => runs.check_runs);

const commitStatusStates = new Map<string, ActivityCheckState>([
  ['success', 'success'],
  ['pending', 'pending'],
]);

/** `GET /repos/{owner}/{repo}/commits/{sha}/status`: the commit statuses beside the check runs. */
export const githubGuestCommitStatusSchema = z
  .object({
    statuses: z.array(
      z
        .object({
          context: z.string().min(1),
          state: z.string(),
          target_url: webUrlSchema.nullable().catch(null),
          description: z.string().nullable(),
        })
        .transform((status) => ({
          name: status.context,
          kind: 'status' as const,
          app: null,
          state: commitStatusStates.get(status.state) ?? 'failure',
          url: status.target_url,
          description: status.description,
        })),
    ),
  })
  .transform((combined) => combined.statuses);

export type GithubGuestCheck = Pick<
  ActivityCheck,
  'name' | 'kind' | 'app' | 'state' | 'url' | 'description'
>;

/** `GET /repos/{owner}/{repo}/actions/runs`, each run with its conclusion as GitHub names it, or null while it runs. */
export const githubGuestWorkflowRunsSchema = z
  .object({
    workflow_runs: z.array(
      z.object({
        node_id: z.string().min(1),
        name: z.string().min(1).nullable(),
        run_number: z.int().positive(),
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
      workflowName: run.name ?? 'Workflow',
      runNumber: run.run_number,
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
