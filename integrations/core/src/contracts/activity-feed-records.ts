import { z } from 'zod';

import { externalRecordSchema } from '#src/contracts/external-record.ts';
import { readBudgetFields } from '#src/contracts/read-budget/read-budget-report.ts';
import { activityMergeStateSchema } from '#src/contracts/activity-pull-request/activity-merge-state.ts';
import {
  type activityChecksSchema,
  activityPullRequestChecksFields,
} from '#src/contracts/activity-pull-request/activity-pull-request-checks-records.ts';
import {
  activityLatestReviewsSchema,
  activityPullRequestSizeSchema,
} from '#src/contracts/activity-pull-request/activity-pull-request-review-records.ts';
import { checkStateSchema } from '#src/contracts/source-control-records.ts';

const timestampSchema = z.iso.datetime({ offset: true });

const handleSchema = z
  .string()
  .min(1)
  .describe('The account handle as the provider shows it.');

/** A link a person can open: an http(s) URL. A provider's `javascript:` or app-scheme link is not one. */
export const webUrlSchema = z.url({ protocol: /^https?$/u });

export const activityQuerySchema = z.object({
  installationId: z.string().min(1),
  account: z.object({
    login: handleSchema,
    kind: z.enum(['organization', 'user']),
  }),
  viewerLogin: handleSchema.describe(
    'The person the activity is for: whose reviews are requested, who authored, who is assigned.',
  ),
  activeSince: timestampSchema.describe(
    'The oldest push that makes a repository worth reading. Providers read the default branch and releases of every repository pushed to since then, plus any repository the viewer currently has open work in, whenever it was last pushed to, plus the watched and failing repositories, up to their cap. Watched and failing repositories come first, then the rest most recently active first.',
  ),
  watchedRepositories: z
    .array(z.string().min(1))
    .describe(
      'Repositories as `owner/name` the viewer asked to keep watching. Providers read them whatever their activity.',
    ),
  failingRepositories: z
    .array(z.string().min(1))
    .describe(
      'Repositories as `owner/name` whose default branch was failing at the last read. Providers read them whatever their activity, so a dormant failing repository stays visible until it is green.',
    ),
  since: timestampSchema.describe(
    'The oldest merge or release worth reading. Pull requests merged and releases published before it are left out.',
  ),
});

export const activityRepositorySchema = externalRecordSchema.extend({
  fullName: z.string().min(1),
  defaultBranch: z
    .string()
    .min(1)
    .nullable()
    .describe('Null for an empty repository.'),
  archived: z.boolean(),
  unreadableReason: z
    .string()
    .nullish()
    .describe(
      'Why the connection could not read the repository’s default branch or its checks, as a person should read it. Null or absent when it could, which is every read an installation makes.',
    ),
});

export const activityCheckStateSchema = z.enum([
  'success',
  'failure',
  'pending',
  'neutral',
  'skipped',
]);

export const activityCheckSchema = z.object({
  subjectKind: z
    .enum(['default_branch', 'pull_request'])
    .describe(
      'What the check ran on: a repository’s default branch head, or the head of one of the viewer’s pull requests.',
    ),
  subjectId: z
    .string()
    .min(1)
    .describe(
      'The provider’s id of the repository whose default branch, or of the pull request, the check ran on.',
    ),
  headSha: z.string().min(1),
  name: z
    .string()
    .min(1)
    .describe(
      'What the provider shows the check as: a check run’s name or a commit status’s context.',
    ),
  kind: z.enum(['check_run', 'status']),
  app: z
    .string()
    .min(1)
    .nullable()
    .describe(
      'The slug of the app that reported a check run. Null for a commit status.',
    ),
  state: activityCheckStateSchema,
  url: webUrlSchema
    .nullable()
    .describe('Where the provider shows the check’s details.'),
  description: z
    .string()
    .nullable()
    .optional()
    .describe('The check’s own summary, when supplied.'),
  workflowRunId: z
    .int()
    .nullable()
    .describe(
      'The Actions workflow run a check run belongs to. Null for anything but an Actions run.',
    ),
  jobId: z
    .int()
    .nullable()
    .describe(
      'The Actions job a check run is. Null for anything but an Actions run.',
    ),
});

export const activityDefaultBranchSchema = z.object({
  repositoryId: z.string().min(1),
  branch: z.string().min(1),
  headSha: z.string().min(1),
  state: checkStateSchema
    .nullable()
    .describe(
      'How the head’s checks add up. Null when the head has no checks or the provider refused to show them.',
    ),
  checksTruncated: z
    .boolean()
    .describe(
      'True when the head has more checks than the read could name, so `checks` lists only some of them.',
    ),
  passedWorkflows: z.array(z.string().min(1)),
});

export const activityReviewerSchema = z.object({
  kind: z.enum(['user', 'team']),
  name: handleSchema,
});

export const activityIssueReferenceSchema = z.object({
  repository: z
    .string()
    .min(1)
    .describe('The full name of the repository the issue is in.'),
  number: z.int().positive(),
});

export const activityPullRequestSchema = externalRecordSchema.extend({
  repositoryId: z.string().min(1),
  number: z.int().positive(),
  title: z.string(),
  author: handleSchema.nullable().describe('Null for a deleted account.'),
  authorAvatarUrl: webUrlSchema
    .nullable()
    .describe('Null when the author has none or the account is deleted.'),
  authorIsBot: z.boolean().describe('True when a bot account opened it.'),
  state: z.enum(['open', 'closed', 'merged']),
  draft: z.boolean(),
  mergeable: z.enum(['mergeable', 'conflicting', 'unknown']),
  mergeState: activityMergeStateSchema
    .nullable()
    .describe('Null when the provider does not report one.'),
  reviewDecision: z
    .enum(['approved', 'changes_requested', 'review_required'])
    .nullable(),
  headRef: z.string().min(1),
  headSha: z.string().min(1),
  requestedReviewers: z.array(activityReviewerSchema),
  ...activityPullRequestChecksFields,
  size: activityPullRequestSizeSchema
    .nullable()
    .describe('Null when the provider does not report one.'),
  latestReviews: activityLatestReviewsSchema,
  closingIssues: z
    .array(activityIssueReferenceSchema)
    .describe(
      'The issues the pull request closes when it merges, as the provider links them. Empty when it closes none, or when the read did not ask.',
    ),
  mergedAt: timestampSchema
    .nullable()
    .describe('When the pull request was merged. Null while it is not merged.'),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});

export const activityReleaseSchema = externalRecordSchema.extend({
  repositoryId: z.string().min(1),
  tagName: z.string().min(1),
  name: z
    .string()
    .min(1)
    .nullable()
    .describe('Null when the release has no title of its own.'),
  author: handleSchema.nullable().describe('Null for a deleted account.'),
  authorAvatarUrl: webUrlSchema
    .nullable()
    .describe('Null when the author has none or the account is deleted.'),
  prerelease: z.boolean(),
  createdAt: timestampSchema.nullable(),
  publishedAt: timestampSchema,
});

export const activityRunSchema = externalRecordSchema.extend({
  repositoryId: z.string().min(1),
  pullRequestId: z
    .string()
    .min(1)
    .nullable()
    .describe(
      'The viewer’s pull request whose head it ran on, or null on the default branch.',
    ),
  workflowName: z.string().min(1),
  runNumber: z.int().positive(),
  branch: z.string().min(1),
  headSha: z.string().min(1),
  event: z.string().min(1),
  conclusion: z.enum(['failure', 'timed_out', 'startup_failure']),
  updatedAt: timestampSchema,
});

export const activityIssueSchema = externalRecordSchema.extend({
  repositoryId: z.string().min(1),
  number: z.int().positive(),
  title: z.string(),
  author: handleSchema.nullable(),
  authorAvatarUrl: webUrlSchema
    .nullable()
    .describe('Null when the author has none or the account is deleted.'),
  assignees: z.array(handleSchema),
  updatedAt: timestampSchema,
});

export const activityReleaseReadSchema = z.object({
  repositoryId: z.string().min(1),
  exhaustive: z
    .boolean()
    .describe(
      'True when the read returned fewer releases than it asked for, so it saw every release the repository has.',
    ),
  oldestCreatedAt: timestampSchema
    .nullable()
    .describe(
      'The oldest creation time among the returned releases, including drafts and releases outside the window. Null when the read returned none.',
    ),
  returnedIds: z
    .array(z.string().min(1))
    .describe(
      'The ids of every release the read returned, drafts and releases outside the window included. A stored release whose id is here but absent from `releases` is no longer published within the window.',
    ),
});

/** What one installation shows of a person's work. Every list is capped, so a busy account reads in a bounded number of calls. */
export const activitySchema = z.object({
  repositories: z.array(activityRepositorySchema),
  reviewRequests: z
    .array(activityPullRequestSchema)
    .describe(
      'Open pull requests waiting on the viewer’s review, directly or through a team.',
    ),
  authoredPullRequests: z.array(activityPullRequestSchema),
  mergedPullRequests: z
    .array(activityPullRequestSchema)
    .describe(
      'Pull requests the viewer authored that were merged since the query’s `since`.',
    ),
  releases: z
    .array(activityReleaseSchema)
    .describe(
      'Published releases of the repositories read, since the query’s `since`. Drafts are never read.',
    ),
  releaseReads: z
    .array(activityReleaseReadSchema)
    .describe(
      'The repositories whose releases were read, and how far back the read could see. A release of one of them that `releases` leaves out and that is not older than that was deleted or unpublished.',
    ),
  failedRuns: z
    .array(activityRunSchema)
    .describe(
      'The latest run of each workflow that failed on a default branch head or on the head of one of the viewer’s open pull requests.',
    ),
  defaultBranches: z
    .array(activityDefaultBranchSchema)
    .describe(
      'The head and check state of every default branch that was read.',
    ),
  checks: z
    .array(activityCheckSchema)
    .describe(
      'Every check on the head of each default branch read, and the failing checks on the head of each of the viewer’s open pull requests.',
    ),
  assignedIssues: z.array(activityIssueSchema),
  truncated: z.boolean().describe('True when a cap cut a list short.'),
  ...readBudgetFields,
});

export type ActivityQuery = z.infer<typeof activityQuerySchema>;
export type ActivityRepository = z.infer<typeof activityRepositorySchema>;
export type ActivityChecks = z.infer<typeof activityChecksSchema>;
export type ActivityCheckState = z.infer<typeof activityCheckStateSchema>;
export type ActivityCheck = z.infer<typeof activityCheckSchema>;
export type ActivityDefaultBranch = z.infer<typeof activityDefaultBranchSchema>;
export type ActivityReviewer = z.infer<typeof activityReviewerSchema>;
export type ActivityIssueReference = z.infer<
  typeof activityIssueReferenceSchema
>;
export type ActivityPullRequest = z.infer<typeof activityPullRequestSchema>;
export type ActivityRelease = z.infer<typeof activityReleaseSchema>;
export type ActivityReleaseRead = z.infer<typeof activityReleaseReadSchema>;
export type ActivityRun = z.infer<typeof activityRunSchema>;
export type ActivityIssue = z.infer<typeof activityIssueSchema>;
export type Activity = z.infer<typeof activitySchema>;
