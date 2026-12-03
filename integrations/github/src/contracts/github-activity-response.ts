import {
  activityMergeStateSchema,
  type ActivityChecks,
  type ActivityRepository,
  type ActivityReviewer,
  type CheckState,
  webUrlSchema,
} from '@dash/integrations-core';
import { z } from 'zod';

import {
  githubBranchSuiteSchema,
  githubFailedSuiteSchema,
} from '#src/contracts/github-suite/github-suite-response.ts';
import {
  type GithubCheckContext,
  githubCheckContextNodesSchema,
} from '#src/contracts/github-check/github-check-response.ts';

const successfulCheckRuns = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);
const failedCheckRuns = new Set([
  'FAILURE',
  'TIMED_OUT',
  'CANCELLED',
  'ACTION_REQUIRED',
  'STARTUP_FAILURE',
  'ERROR',
]);

const loginSchema = z.object({ login: z.string().min(1) });

const authorSchema = loginSchema.extend({
  avatarUrl: webUrlSchema
    .nullable()
    .catch(null)
    .describe('Null when GitHub sends none, so a bad URL never fails a read.'),
});

export const githubRepositoryNodeSchema = z
  .object({
    id: z.string().min(1),
    nameWithOwner: z.string().min(1),
    url: z.url(),
    isArchived: z.boolean(),
    defaultBranchRef: z.object({ name: z.string().min(1) }).nullable(),
  })
  .transform((repository): ActivityRepository => ({
    provider: 'github',
    externalId: repository.id,
    url: repository.url,
    fullName: repository.nameWithOwner,
    defaultBranch: repository.defaultBranchRef?.name ?? null,
    archived: repository.isArchived,
  }));

const countsSchema = z.array(
  z.object({ state: z.string(), count: z.int().nonnegative() }),
);

const rollupStateSchema = z
  .enum(['SUCCESS', 'FAILURE', 'ERROR', 'PENDING', 'EXPECTED'])
  .transform((state): CheckState => {
    if (state === 'SUCCESS') {
      return 'success';
    }
    return state === 'FAILURE' || state === 'ERROR' ? 'failure' : 'pending';
  });

/** A pull request head's checks as counts, plus the checks themselves when the query named them. */
export interface GithubPullRequestChecks {
  summary: ActivityChecks;
  contexts: GithubCheckContext[];
}

const checksSchema = z
  .object({
    state: rollupStateSchema,
    contexts: z.object({
      checkRunCountsByState: countsSchema.nullable(),
      statusContextCountsByState: countsSchema.nullable(),
      nodes: githubCheckContextNodesSchema,
    }),
  })
  .transform((rollup): GithubPullRequestChecks => {
    const counts = { success: 0, failure: 0, pending: 0 };
    for (const { state, count } of [
      ...(rollup.contexts.checkRunCountsByState ?? []),
      ...(rollup.contexts.statusContextCountsByState ?? []),
    ]) {
      const bucket: CheckState = successfulCheckRuns.has(state)
        ? 'success'
        : failedCheckRuns.has(state)
          ? 'failure'
          : 'pending';
      counts[bucket] += count;
    }
    return {
      summary: { state: rollup.state, ...counts },
      contexts: rollup.contexts.nodes,
    };
  });

const branchRollupSchema = z
  .object({
    state: rollupStateSchema,
    contexts: z.object({
      totalCount: z.int().nonnegative(),
      nodes: githubCheckContextNodesSchema,
    }),
  })
  .transform((rollup) => ({
    state: rollup.state,
    contexts: rollup.contexts.nodes,
    truncated: rollup.contexts.totalCount > rollup.contexts.nodes.length,
  }));

const reviewerSchema = z
  .object({
    __typename: z.string(),
    login: z.string().min(1).optional(),
    slug: z.string().min(1).optional(),
  })
  .nullable()
  .transform((reviewer): ActivityReviewer | null => {
    if (reviewer?.slug !== undefined) {
      return { kind: 'team', name: reviewer.slug };
    }
    return reviewer?.login === undefined
      ? null
      : { kind: 'user', name: reviewer.login };
  });

const reviewNodeSchema = z.object({
  author: loginSchema
    .nullable()
    .transform((author) => author?.login ?? 'ghost'),
  state: z.enum([
    'PENDING',
    'COMMENTED',
    'APPROVED',
    'CHANGES_REQUESTED',
    'DISMISSED',
  ]),
  submittedAt: z.iso.datetime({ offset: true }).nullable(),
  commit: z.object({ oid: z.string().min(1) }).nullable(),
});

export const githubPullRequestNodeSchema = z.object({
  id: z.string().min(1),
  number: z.int().positive(),
  title: z.string(),
  url: z.url(),
  state: z
    .enum(['OPEN', 'CLOSED', 'MERGED'])
    .transform((value) => value.toLowerCase())
    .pipe(z.enum(['open', 'closed', 'merged'])),
  isDraft: z.boolean(),
  mergeable: z
    .enum(['MERGEABLE', 'CONFLICTING', 'UNKNOWN'])
    .transform((value) => value.toLowerCase())
    .pipe(z.enum(['mergeable', 'conflicting', 'unknown'])),
  mergeStateStatus: z
    .enum([
      'BEHIND',
      'BLOCKED',
      'CLEAN',
      'DIRTY',
      'DRAFT',
      'HAS_HOOKS',
      'UNKNOWN',
      'UNSTABLE',
    ])
    .transform((value) => value.toLowerCase())
    .pipe(activityMergeStateSchema)
    .nullable(),
  reviewDecision: z
    .enum(['APPROVED', 'CHANGES_REQUESTED', 'REVIEW_REQUIRED'])
    .transform((value) => value.toLowerCase())
    .pipe(z.enum(['approved', 'changes_requested', 'review_required']))
    .nullable(),
  closingIssuesReferences: z
    .object({
      nodes: z.array(
        z.object({
          number: z.int().positive(),
          repository: z.object({ nameWithOwner: z.string().min(1) }),
        }),
      ),
    })
    .optional(),
  additions: z.int().nonnegative(),
  deletions: z.int().nonnegative(),
  changedFiles: z.int().nonnegative(),
  latestReviews: z
    .object({ nodes: z.array(reviewNodeSchema) })
    .default({ nodes: [] }),
  mergedAt: z.iso.datetime({ offset: true }).nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  headRefName: z.string().min(1),
  headRefOid: z.string().min(1),
  author: authorSchema.nullable(),
  repository: githubRepositoryNodeSchema,
  reviewRequests: z.object({
    nodes: z.array(z.object({ requestedReviewer: reviewerSchema })),
  }),
  commits: z.object({
    nodes: z.array(
      z.object({
        commit: z.object({
          statusCheckRollup: checksSchema.nullable(),
          checkSuites: z.object({ nodes: z.array(githubFailedSuiteSchema) }),
        }),
      }),
    ),
  }),
});

export const githubIssueNodeSchema = z.object({
  id: z.string().min(1),
  number: z.int().positive(),
  title: z.string(),
  url: z.url(),
  updatedAt: z.iso.datetime({ offset: true }),
  author: authorSchema.nullable(),
  repository: githubRepositoryNodeSchema,
  assignees: z.object({ nodes: z.array(loginSchema) }),
});

export const githubReleaseNodeSchema = z.object({
  id: z.string().min(1),
  name: z
    .string()
    .nullable()
    .transform((name) => (name === null || name === '' ? null : name)),
  tagName: z.string().min(1),
  url: z.url(),
  isDraft: z.boolean(),
  isPrerelease: z.boolean(),
  createdAt: z.iso.datetime({ offset: true }),
  publishedAt: z.iso.datetime({ offset: true }).nullable(),
  author: authorSchema.nullable(),
});

const searchPageSchema = <T extends z.ZodType>(node: T) =>
  z.object({
    pageInfo: z.object({
      hasNextPage: z.boolean(),
      endCursor: z.string().nullable(),
    }),
    nodes: z.array(node),
  });

export const githubSearchDataSchema = z.object({
  review: searchPageSchema(githubPullRequestNodeSchema).optional(),
  authored: searchPageSchema(githubPullRequestNodeSchema).optional(),
  assigned: searchPageSchema(githubIssueNodeSchema).optional(),
  merged: searchPageSchema(githubPullRequestNodeSchema).optional(),
});

export const githubDefaultBranchNodeSchema = z
  .object({
    id: z.string().min(1),
    nameWithOwner: z.string().min(1),
    url: z.url(),
    isArchived: z.boolean(),
    defaultBranchRef: z
      .object({
        name: z.string().min(1),
        target: z
          .object({
            oid: z.string().min(1).optional(),
            statusCheckRollup: branchRollupSchema.nullable().optional(),
            checkSuites: z
              .object({ nodes: z.array(githubBranchSuiteSchema) })
              .optional(),
          })
          .nullable(),
      })
      .nullable(),
  })
  .nullable();

export const githubReleasesNodeSchema = z
  .object({
    id: z.string().min(1),
    releases: z.object({ nodes: z.array(githubReleaseNodeSchema) }),
  })
  .nullable();

const githubGraphqlDataSchema = z.record(z.string(), z.json());

export const githubGraphqlEnvelopeSchema = z.object({
  data: githubGraphqlDataSchema.nullable().optional(),
  errors: z
    .array(
      z.object({
        type: z.string().optional(),
        message: z.string(),
        path: z
          .array(z.union([z.string(), z.int()]))
          .optional()
          .describe(
            'Where in the document the error happened, from the root field down; absent for an error about the whole request.',
          ),
      }),
    )
    .optional(),
});

export type GithubPullRequestNode = z.infer<typeof githubPullRequestNodeSchema>;
export type GithubReleaseNode = z.infer<typeof githubReleaseNodeSchema>;
export type GithubIssueNode = z.infer<typeof githubIssueNodeSchema>;
export type GithubFailedSuite = z.infer<typeof githubFailedSuiteSchema>;
export type GithubDefaultBranchNode = z.infer<
  typeof githubDefaultBranchNodeSchema
>;
export type GithubReleasesNode = z.infer<typeof githubReleasesNodeSchema>;
export type GithubSearchData = z.infer<typeof githubSearchDataSchema>;
export type GithubGraphqlData = z.infer<typeof githubGraphqlDataSchema>;
export type GithubGraphqlVariables = Readonly<
  Record<string, string | number | boolean | null | readonly string[]>
>;
