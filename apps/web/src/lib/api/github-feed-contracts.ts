import { z } from 'zod';
import { linkSchema } from '#lib/api/github-account-contracts.ts';
import {
  type GithubFeedConnection,
  githubFeedConnectionSchema,
} from '#lib/api/github-feed-connection/github-feed-connection-contract.ts';
import {
  authorAvatarUrlSchema,
  authorIsBotSchema,
} from '#lib/api/github-authors/github-author-contract.ts';
import {
  checksUnreadableSchema,
  checkStateSchema,
  pullRequestChecksSchema,
} from '#lib/api/github-pull-request-checks/github-pull-request-checks-contract.ts';
import { snoozeFields } from '#lib/api/review-snoozes/snooze-contract.ts';

const watchSourceSchema = z.enum(['rule', 'repo']);

const watchedStateSchema = z.enum(['failing', 'pending', 'passing', 'none']);

const checkOutcomeSchema = z.enum([
  'success',
  'failure',
  'pending',
  'neutral',
  'skipped',
]);

const checkJobIdSchema = z
  .number()
  .int()
  .nullable()
  .default(null)
  .describe(
    'The Actions job whose log can be read. Null for other checks and older feed responses without a job ID.',
  );

const feedItemSchema = z.object({
  id: z.string(),
  connectionIds: z
    .array(z.string())
    .describe(
      'Every connection that read the item, sorted. An item an installation and a guest token both see appears once and names both, so filtering by either connection finds it.',
    ),
  repository: z.object({ fullName: z.string(), url: linkSchema }),
  url: linkSchema,
  updatedAt: z.coerce.date(),
});

export const githubFeedIssueReferenceSchema = z.object({
  repository: z.string(),
  number: z.number().int(),
});

export const githubFeedPullRequestSchema = feedItemSchema.extend({
  mergedAt: z.coerce
    .date()
    .nullable()
    .describe('When the pull request was merged. Null while it is not merged.'),
  createdAt: z.coerce.date(),
  number: z.number().int(),
  title: z.string(),
  author: z.string().nullable(),
  authorAvatarUrl: authorAvatarUrlSchema,
  authorIsBot: authorIsBotSchema,
  state: z.enum(['open', 'closed', 'merged']),
  draft: z.boolean(),
  mergeable: z.enum(['mergeable', 'conflicting', 'unknown']),
  mergeState: z
    .enum([
      'clean',
      'blocked',
      'behind',
      'unstable',
      'dirty',
      'draft',
      'has_hooks',
      'unknown',
    ])
    .nullable()
    .describe(
      'Null until the pull request is next read from GitHub; GitHub reports a state it is still computing as unknown.',
    ),
  reviewDecision: z
    .enum(['approved', 'changes_requested', 'review_required'])
    .nullable(),
  headSha: z.string(),
  closingIssues: z
    .array(githubFeedIssueReferenceSchema)
    .default([])
    .describe(
      'The issues the pull request closes, which Home uses to place a merge under its epic. Only recent merges name them.',
    ),
  requestedReviewers: z.array(
    z.object({ kind: z.enum(['user', 'team']), name: z.string() }),
  ),
  checks: pullRequestChecksSchema,
  checksUnreadable: checksUnreadableSchema,
  size: z
    .object({
      additions: z.number().int(),
      deletions: z.number().int(),
      changedFiles: z.number().int(),
    })
    .nullable()
    .default(null)
    .describe(
      'Null when GitHub reported no size and for older feed responses without one.',
    ),
  botReview: z
    .object({
      state: z.enum(['approved', 'changes_requested', 'commented']),
      submittedAt: z.coerce.date(),
      current: z
        .boolean()
        .describe(
          'False when the review was left on an older push than the pull request’s current head.',
        ),
    })
    .nullable()
    .default(null)
    .describe(
      'The review bot’s latest review. Null when it has left none and for older feed responses without one.',
    ),
});

export const githubFeedMyPullRequestSchema = githubFeedPullRequestSchema.extend(
  {
    headRef: z
      .string()
      .default('')
      .describe('The branch the pull request is opened from.'),
    failingChecks: z
      .array(
        z.object({
          name: z.string(),
          kind: z.enum(['check_run', 'status']),
          app: z
            .string()
            .nullable()
            .describe(
              'The app that reported a check run. Null for a commit status.',
            ),
          url: linkSchema.nullable(),
          description: z.string().nullable().default(null),
          jobId: checkJobIdSchema,
        }),
      )
      .describe(
        'The checks failing on the head commit, as many as Dash could name.',
      ),
    checkCount: z
      .number()
      .int()
      .describe(
        'How many checks and statuses the head commit has, passing or not.',
      ),
  },
);

export const githubFeedCheckSchema = z.object({
  name: z.string(),
  kind: z.enum(['check_run', 'status']),
  app: z
    .string()
    .nullable()
    .describe('The app that reported a check run. Null for a commit status.'),
  state: checkOutcomeSchema,
  url: linkSchema.nullable(),
  description: z.string().nullable().default(null),
  jobId: checkJobIdSchema,
  failingSince: z.coerce
    .date()
    .nullable()
    .describe(
      'When the check began failing, kept only across consecutive failing reads. A pending, success, neutral or skipped read clears it, so a later failure starts afresh. Null unless it is failing.',
    ),
  watched: z
    .boolean()
    .describe(
      'Whether the check counts toward `watchedState`: a repository says to watch it, or a rule matches its name and the repository doesn’t ignore it.',
    ),
  watchSource: watchSourceSchema
    .nullable()
    .describe(
      'What made the check watched: a rule for every repository, or this repository’s own exception. Null when it isn’t watched.',
    ),
});

export const githubFeedDefaultBranchSchema = z.object({
  repository: z.object({ fullName: z.string(), url: linkSchema }),
  connectionIds: z
    .array(z.string())
    .describe(
      'Every connection that read this repository, sorted. The checks come from the one that synced most recently.',
    ),
  branch: z.string(),
  headSha: z.string(),
  state: checkStateSchema
    .nullable()
    .describe(
      'How the head’s checks add up. Null when the head has no checks or Dash could not read them.',
    ),
  watchedState: watchedStateSchema.describe(
    'How the head’s watched checks add up, ignoring the rest. `none` when nothing on the head is watched, and then the repository is in no failure count.',
  ),
  checksTruncated: z
    .boolean()
    .describe(
      'True when the head has more checks than Dash could name, so `checks` lists only some of them.',
    ),
  checks: z
    .array(githubFeedCheckSchema)
    .describe('Failing checks first, then by name.'),
});

export const githubFeedUnreadableRepositorySchema = z.object({
  repository: z.object({ fullName: z.string(), url: linkSchema }),
  connectionIds: z
    .array(z.string())
    .describe('Every connection whose token could not read this repository.'),
  reason: z
    .string()
    .describe(
      'Why the token could not read the repository’s default branch or checks, as a person should read it.',
    ),
});

export const githubFeedRunSchema = feedItemSchema.extend({
  workflowName: z.string(),
  runNumber: z.number().int(),
  branch: z.string(),
  headSha: z.string(),
  event: z.string(),
  conclusion: z.enum(['failure', 'timed_out', 'startup_failure']),
  pullRequestId: z.string().nullable(),
});

export const githubFeedReleaseSchema = feedItemSchema
  .omit({ updatedAt: true })
  .extend({
    tagName: z.string(),
    name: z
      .string()
      .nullable()
      .describe('Null when the release has no title of its own.'),
    author: z.string().nullable(),
    authorAvatarUrl: authorAvatarUrlSchema,
    prerelease: z.boolean(),
    publishedAt: z.coerce.date(),
  });

export const githubFeedIssueSchema = feedItemSchema.extend({
  number: z.number().int(),
  title: z.string(),
  author: z.string().nullable(),
  authorAvatarUrl: authorAvatarUrlSchema,
  assignees: z.array(z.string()),
});

/** `GET /integrations/github/feed` on Mission Control. */
export const githubFeedSchema = z.object({
  connections: z.array(githubFeedConnectionSchema),
  reviewRequests: z.array(githubFeedPullRequestSchema.extend(snoozeFields)),
  myPullRequests: z.array(githubFeedMyPullRequestSchema),
  recentMerges: z
    .array(githubFeedPullRequestSchema)
    .describe(
      'The viewer’s pull requests merged in the last 48 hours; Home shows the last 24.',
    ),
  releases: z
    .array(githubFeedReleaseSchema)
    .describe(
      'Releases published in the last 48 hours; Home shows the last 24.',
    ),
  failedRuns: z.array(githubFeedRunSchema),
  defaultBranches: z.array(githubFeedDefaultBranchSchema),
  unreadableRepositories: z
    .array(githubFeedUnreadableRepositorySchema)
    .default([])
    .describe(
      'Repositories a watch covers that a connection’s token could not read. Empty for older feed responses without the list.',
    ),
  assignedIssues: z.array(githubFeedIssueSchema),
});

export type WatchedState = z.infer<typeof watchedStateSchema>;
export type WatchSource = z.infer<typeof watchSourceSchema>;
export type GithubFeed = z.infer<typeof githubFeedSchema>;
export type { GithubFeedConnection };
export { githubFeedConnectionSchema };
export type GithubFeedUnreadableRepository = z.infer<
  typeof githubFeedUnreadableRepositorySchema
>;
export type GithubFeedIssueReference = z.infer<
  typeof githubFeedIssueReferenceSchema
>;
export type GithubFeedPullRequest = z.infer<typeof githubFeedPullRequestSchema>;
export type GithubFeedMyPullRequest = z.infer<
  typeof githubFeedMyPullRequestSchema
>;
export type GithubFeedCheck = z.infer<typeof githubFeedCheckSchema>;
export type GithubFeedDefaultBranch = z.infer<
  typeof githubFeedDefaultBranchSchema
>;
export type GithubFeedRelease = z.infer<typeof githubFeedReleaseSchema>;
export type GithubFeedRun = z.infer<typeof githubFeedRunSchema>;
export type GithubFeedIssue = z.infer<typeof githubFeedIssueSchema>;
