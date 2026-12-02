import type {
  Mention,
  WebhookMentionReader,
  WebhookPayload,
} from '@dash/integrations-core';
import type { z } from 'zod';

import {
  githubIssueCommentPayloadSchema,
  githubIssuePayloadSchema,
  githubPullRequestPayloadSchema,
  githubReviewCommentPayloadSchema,
  githubReviewPayloadSchema,
  githubReviewRequestPayloadSchema,
} from '#src/contracts/github-mentions/github-mention-payloads.ts';
import { GithubMentionRecord } from '#src/services/github-mentions/github-mention-record.ts';

type Reading = (payload: WebhookPayload) => Mention[];

/**
 * Reads the text an installation's webhook deliveries carry: issue comments, pull request
 * review comments and reviews, and the bodies of issues and pull requests, when they are
 * written or edited. A pull request whose review is requested yields a `review-request`
 * record naming the reviewer. Any other delivery, and a payload that is not the shape GitHub
 * documents, yields none.
 */
export class GithubWebhookMentionReader implements WebhookMentionReader {
  private readonly readings = new Map<string, Reading>([
    ['issue_comment.created', (payload) => this.issueComment(payload)],
    ['issue_comment.edited', (payload) => this.issueComment(payload)],
    [
      'pull_request_review_comment.created',
      (payload) => this.reviewComment(payload),
    ],
    [
      'pull_request_review_comment.edited',
      (payload) => this.reviewComment(payload),
    ],
    ['pull_request_review.submitted', (payload) => this.review(payload)],
    ['pull_request_review.edited', (payload) => this.review(payload)],
    ['issues.opened', (payload) => this.issue(payload)],
    ['issues.edited', (payload) => this.issue(payload)],
    ['pull_request.opened', (payload) => this.pullRequest(payload)],
    ['pull_request.edited', (payload) => this.pullRequest(payload)],
    ['pull_request.review_requested', (payload) => this.reviewRequest(payload)],
  ]);

  read(props: {
    event: string;
    action: string | null;
    payload: WebhookPayload;
  }): Mention[] {
    const reading = this.readings.get(`${props.event}.${props.action ?? ''}`);
    return reading === undefined ? [] : reading(props.payload);
  }

  private issueComment(payload: WebhookPayload): Mention[] {
    return this.parsed(githubIssueCommentPayloadSchema, payload, (found) => [
      GithubMentionRecord.from({
        externalId: found.comment.node_id,
        url: found.comment.html_url,
        kind: 'comment',
        author: found.comment.user,
        body: found.comment.body,
        subject: GithubWebhookMentionReader.subject(found, found.issue),
        createdAt: found.comment.created_at,
      }),
    ]);
  }

  private reviewComment(payload: WebhookPayload): Mention[] {
    return this.parsed(githubReviewCommentPayloadSchema, payload, (found) => [
      GithubMentionRecord.from({
        externalId: found.comment.node_id,
        url: found.comment.html_url,
        kind: 'comment',
        author: found.comment.user,
        body: found.comment.body,
        subject: GithubWebhookMentionReader.subject(found, found.pull_request),
        createdAt: found.comment.created_at,
      }),
    ]);
  }

  private review(payload: WebhookPayload): Mention[] {
    return this.parsed(githubReviewPayloadSchema, payload, (found) => [
      GithubMentionRecord.from({
        externalId: found.review.node_id,
        url: found.review.html_url,
        kind: 'review',
        author: found.review.user,
        body: found.review.body,
        subject: GithubWebhookMentionReader.subject(found, found.pull_request),
        createdAt: found.review.submitted_at,
      }),
    ]);
  }

  private issue(payload: WebhookPayload): Mention[] {
    return this.parsed(githubIssuePayloadSchema, payload, (found) => [
      GithubMentionRecord.from({
        externalId: found.issue.node_id,
        url: found.issue.html_url,
        kind: 'description',
        author: found.issue.user,
        body: found.issue.body,
        subject: GithubWebhookMentionReader.subject(found, found.issue),
        createdAt: found.issue.created_at,
      }),
    ]);
  }

  private pullRequest(payload: WebhookPayload): Mention[] {
    return this.parsed(githubPullRequestPayloadSchema, payload, (found) => [
      GithubMentionRecord.from({
        externalId: found.pull_request.node_id,
        url: found.pull_request.html_url,
        kind: 'description',
        author: found.pull_request.user,
        body: found.pull_request.body,
        subject: GithubWebhookMentionReader.subject(found, found.pull_request),
        createdAt: found.pull_request.created_at,
      }),
    ]);
  }

  private reviewRequest(payload: WebhookPayload): Mention[] {
    return this.parsed(githubReviewRequestPayloadSchema, payload, (found) => {
      if (found.requested_reviewer === undefined) {
        return [];
      }
      const { login } = found.requested_reviewer;
      const request = found.pull_request;
      return [
        GithubMentionRecord.from({
          externalId: `${request.node_id}:review-requested:${login.toLowerCase()}:${request.updated_at}`,
          url: request.html_url,
          kind: 'review-request',
          author: request.user,
          body: `@${login}`,
          subject: GithubWebhookMentionReader.subject(found, request),
          createdAt: request.updated_at,
        }),
      ];
    });
  }

  private parsed<S extends z.ZodType>(
    schema: S,
    payload: WebhookPayload,
    read: (found: z.output<S>) => Mention[],
  ): Mention[] {
    const found = schema.safeParse(payload);
    return found.success ? read(found.data) : [];
  }

  private static subject(
    found: { repository: { full_name: string } },
    on: { number: number; title: string },
  ): string {
    return `${found.repository.full_name}#${String(on.number)} ${on.title}`;
  }
}
