import { z } from 'zod';

import {
  guestPullRequestDetailsQuerySchema,
  pullRequestDetailsQuerySchema,
} from '#src/contracts/pull-request-details/pull-request-details-records.ts';

const maxBytesSchema = z
  .int()
  .positive()
  .describe(
    'The most bytes of patch text to read. Reading stops at the first file whose patch would pass it.',
  );

export const pullRequestDiffQuerySchema = pullRequestDetailsQuerySchema.extend({
  maxBytes: maxBytesSchema,
});

export const guestPullRequestDiffQuerySchema =
  guestPullRequestDetailsQuerySchema.extend({ maxBytes: maxBytesSchema });

export const pullRequestDiffLineSchema = z.object({
  kind: z.enum(['context', 'added', 'removed']),
  text: z.string().describe('The line without its `+`, `-` or space marker.'),
  oldLine: z
    .int()
    .positive()
    .nullable()
    .describe('Null for an added line, which the old file did not have.'),
  newLine: z
    .int()
    .positive()
    .nullable()
    .describe('Null for a removed line, which the new file no longer has.'),
});

export const pullRequestDiffHunkSchema = z.object({
  id: z
    .string()
    .min(1)
    .describe(
      'Deterministic from the file path and the hunk’s range, such as `src/app.ts@-10,6+10,8`, so reading the same head again gives the same ids.',
    ),
  header: z.string().describe('The `@@ … @@` line as the provider wrote it.'),
  section: z
    .string()
    .describe(
      'The text after the range, usually the enclosing function. Empty when there is none.',
    ),
  oldStart: z.int().nonnegative(),
  oldLines: z.int().nonnegative(),
  newStart: z.int().nonnegative(),
  newLines: z.int().nonnegative(),
  lines: z.array(pullRequestDiffLineSchema),
});

export const pullRequestDiffFileSchema = z.object({
  path: z.string().min(1),
  previousPath: z
    .string()
    .min(1)
    .nullable()
    .describe('Where a renamed or copied file came from. Null otherwise.'),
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
  patch: z
    .enum(['present', 'absent', 'cut'])
    .describe(
      '`absent` when the provider sent no patch, as for a binary or very large file, and `cut` when the byte cap dropped it.',
    ),
  hunks: z
    .array(pullRequestDiffHunkSchema)
    .describe('Empty unless `patch` is `present`.'),
});

/** A pull request's changed files as hunks, in the provider's order. Never stored. */
export const pullRequestDiffSchema = z.object({
  headSha: z
    .string()
    .min(1)
    .describe('The head commit the provider reports for the pull request.'),
  files: z.array(pullRequestDiffFileSchema),
  truncated: z
    .boolean()
    .describe(
      'True when the byte cap cut a patch or the provider lists as many files as it will return. Once a patch is cut reading stops, so files on later pages are not listed. Exactly 3,000 files also report true.',
    ),
  bytes: z.int().nonnegative().describe('The bytes of patch text kept.'),
  maxBytes: maxBytesSchema,
});

export type PullRequestDiffQuery = z.infer<typeof pullRequestDiffQuerySchema>;
export type GuestPullRequestDiffQuery = z.infer<
  typeof guestPullRequestDiffQuerySchema
>;
export type PullRequestDiffLine = z.infer<typeof pullRequestDiffLineSchema>;
export type PullRequestDiffHunk = z.infer<typeof pullRequestDiffHunkSchema>;
export type PullRequestDiffFile = z.infer<typeof pullRequestDiffFileSchema>;
export type PullRequestDiff = z.infer<typeof pullRequestDiffSchema>;
