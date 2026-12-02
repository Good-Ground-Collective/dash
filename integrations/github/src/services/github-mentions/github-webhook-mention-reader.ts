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
        externalId: found.comment.nodeId,
        url: found.comment.url,
        kind: 'comment',
        author: found.comment.author,
        body: found.comment.body,
        subject: GithubWebhookMentionReader.subject(found, found.issue),
        createdAt: found.comment.createdAt,
      }),
    ]);
  }

  private reviewComment(payload: WebhookPayload): Mention[] {
    return this.parsed(githubReviewCommentPayloadSchema, payload, (found) => [
      GithubMentionRecord.from({
        externalId: found.comment.nodeId,
        url: found.comment.url,
        kind: 'comment',
        author: found.comment.author,
        body: found.comment.body,
        subject: GithubWebhookMentionReader.subject(found, found.pullRequest),
        createdAt: found.comment.createdAt,
      }),
    ]);
  }

  private review(payload: WebhookPayload): Mention[] {
    return this.parsed(githubReviewPayloadSchema, payload, (found) => [
      GithubMentionRecord.from({
        externalId: found.review.nodeId,
        url: found.review.url,
        kind: 'review',
        author: found.review.author,
        body: found.review.body,
        subject: GithubWebhookMentionReader.subject(found, found.pullRequest),
        createdAt: found.review.createdAt,
      }),
    ]);
  }

  private issue(payload: WebhookPayload): Mention[] {
    return this.parsed(githubIssuePayloadSchema, payload, (found) => [
      GithubMentionRecord.from({
        externalId: found.issue.nodeId,
        url: found.issue.url,
        kind: 'description',
        author: found.issue.author,
        body: found.issue.body,
        subject: GithubWebhookMentionReader.subject(found, found.issue),
        createdAt: found.issue.createdAt,
      }),
    ]);
  }

  private pullRequest(payload: WebhookPayload): Mention[] {
    return this.parsed(githubPullRequestPayloadSchema, payload, (found) => [
      GithubMentionRecord.from({
        externalId: found.pullRequest.nodeId,
        url: found.pullRequest.url,
        kind: 'description',
        author: found.pullRequest.author,
        body: found.pullRequest.body,
        subject: GithubWebhookMentionReader.subject(found, found.pullRequest),
        createdAt: found.pullRequest.createdAt,
      }),
    ]);
  }

  private reviewRequest(payload: WebhookPayload): Mention[] {
    return this.parsed(githubReviewRequestPayloadSchema, payload, (found) => {
      if (found.requestedReviewer === undefined) {
        return [];
      }
      const { login } = found.requestedReviewer;
      const request = found.pullRequest;
      return [
        GithubMentionRecord.from({
          externalId: `${request.nodeId}:review-requested:${login.toLowerCase()}:${request.updatedAt}`,
          url: request.url,
          kind: 'review-request',
          author: request.author,
          body: `@${login}`,
          subject: GithubWebhookMentionReader.subject(found, request),
          createdAt: request.updatedAt,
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
    found: { repository: { fullName: string } },
    on: { number: number; title: string },
  ): string {
    return `${found.repository.fullName}#${String(on.number)} ${on.title}`;
  }
}
