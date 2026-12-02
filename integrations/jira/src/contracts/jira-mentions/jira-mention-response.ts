import { z } from 'zod';

import { jiraRichTextSchema } from '#src/contracts/jira-rich-text/jira-rich-text.ts';
import { jiraIssueKeySchema } from '#src/contracts/jira-search-queries.ts';

/** Who wrote a comment, as Atlassian describes the account: `atlassian` for a person, `app` for an app or Automation for Jira, `customer` for a portal customer. */
export const jiraMentionAuthorSchema = z
  .object({
    accountId: z.string().min(1),
    displayName: z.string().min(1),
    accountType: z.string().min(1).optional(),
  })
  .transform((account) => ({
    handle: account.accountId,
    name: account.displayName,
    accountType: account.accountType ?? null,
  }));

/** A comment, whose body is a document or older wiki markup. One whose author is gone has no one to credit and reads as absent. */
export const jiraMentionCommentSchema = z
  .object({
    id: z.string().min(1),
    author: jiraMentionAuthorSchema.optional().catch(undefined),
    body: jiraRichTextSchema,
    created: z.coerce
      .date()
      .transform((moment) => moment.toISOString())
      .describe(
        'Jira writes offsets like +0000, so the moment is rewritten as UTC.',
      ),
  })
  .transform((comment) => ({
    id: comment.id,
    author: comment.author,
    text: comment.body.text,
    mentions: comment.body.mentions,
    createdAt: comment.created,
  }));

export type JiraMentionComment = z.output<typeof jiraMentionCommentSchema>;

const jiraMentionIssueSchema = z.object({
  id: z.string().min(1),
  key: jiraIssueKeySchema,
  fields: z.object({
    summary: z.string(),
    updated: z.coerce
      .date()
      .transform((moment) => moment.toISOString())
      .describe(
        'Jira writes offsets like +0000, so the moment is rewritten as UTC.',
      ),
    comment: z
      .object({
        comments: z.array(jiraMentionCommentSchema),
        total: z.int().nonnegative(),
      })
      .nullish(),
  }),
});

export type JiraMentionIssue = z.output<typeof jiraMentionIssueSchema>;

/** `POST /rest/api/3/search/jql` asked for each issue's summary, update time and comments. */
export const jiraMentionIssuesSchema = z.object({
  issues: z.array(jiraMentionIssueSchema),
  nextPageToken: z.string().min(1).nullish(),
  isLast: z.boolean().optional(),
});

/** `GET /rest/api/3/issue/{key}/comment`, for an issue whose comments the search did not carry in full. */
export const jiraMentionCommentPageSchema = z.object({
  comments: z.array(jiraMentionCommentSchema),
});
