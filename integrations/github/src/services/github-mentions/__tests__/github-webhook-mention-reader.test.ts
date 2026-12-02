import type { WebhookPayload } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { GithubWebhookMentionReader } from '#src/services/github-mentions/github-webhook-mention-reader.ts';
import { MentionPayloads } from '#src/services/github-mentions/__tests__/support/mention-payloads.ts';

const reader = new GithubWebhookMentionReader();

describe('GithubWebhookMentionReader what it reads', () => {
  it('reads an issue comment that names someone', () => {
    const [mention, ...rest] = reader.read({
      event: 'issue_comment',
      action: 'created',
      payload: MentionPayloads.issueComment({
        body: '@ada-example can you confirm?',
      }),
    });

    expect(rest).toEqual([]);
    expect(mention).toMatchObject({
      provider: 'github',
      externalId: 'IC_comment',
      kind: 'comment',
      author: { handle: 'grace-example', accountType: 'User' },
      text: '@ada-example can you confirm?',
      subject: 'acme-widgets/storefront#3 Fix the cart',
      createdAt: '2026-12-01T09:00:00Z',
      mentions: [{ handle: 'ada-example', quoted: false }],
    });
  });

  it('reads a review comment, a review and the bodies of an issue and a pull request', () => {
    const read = (event: string, action: string, payload: WebhookPayload) =>
      reader.read({ event, action, payload });

    expect(
      read(
        'pull_request_review_comment',
        'created',
        MentionPayloads.reviewComment(),
      ),
    ).toMatchObject([{ kind: 'comment', externalId: 'PRRC_comment' }]);
    expect(
      read('pull_request_review', 'submitted', MentionPayloads.review()),
    ).toMatchObject([{ kind: 'review', externalId: 'PRR_review' }]);
    expect(read('issues', 'opened', MentionPayloads.issue())).toMatchObject([
      { kind: 'description', externalId: 'I_issue' },
    ]);
    expect(
      read('pull_request', 'opened', MentionPayloads.pullRequest()),
    ).toMatchObject([{ kind: 'description', externalId: 'PR_pull' }]);
  });

  it('reads a bot as the author it is, for the rules to judge', () => {
    const [mention] = reader.read({
      event: 'issue_comment',
      action: 'created',
      payload: MentionPayloads.issueComment({
        body: '@ada-example this build failed',
        user: { login: 'github-actions[bot]', type: 'Bot' },
      }),
    });

    expect(mention?.author).toEqual({
      handle: 'github-actions[bot]',
      name: 'github-actions[bot]',
      accountType: 'Bot',
    });
  });
});

describe('GithubWebhookMentionReader what it leaves', () => {
  it('reads a requested review as a review request naming the reviewer', () => {
    const mentions = reader.read({
      event: 'pull_request',
      action: 'review_requested',
      payload: MentionPayloads.reviewRequested('ada-example'),
    });

    expect(mentions).toMatchObject([
      {
        kind: 'review-request',
        mentions: [{ handle: 'ada-example', quoted: false }],
      },
    ]);
  });

  it('reads nothing from a request made of a team', () => {
    expect(
      reader.read({
        event: 'pull_request',
        action: 'review_requested',
        payload: MentionPayloads.reviewRequested(null),
      }),
    ).toEqual([]);
  });

  it.each([
    ['issue_comment', 'deleted'],
    ['pull_request', 'labeled'],
    ['push', null],
  ])('reads nothing from %s %s', (event, action) => {
    expect(
      reader.read({
        event,
        action,
        payload: MentionPayloads.issueComment({ body: '@ada-example hi' }),
      }),
    ).toEqual([]);
  });

  it('reads nothing from a payload that is not the shape GitHub documents', () => {
    expect(
      reader.read({
        event: 'issue_comment',
        action: 'created',
        payload: { comment: { body: '@ada-example hi' } },
      }),
    ).toEqual([]);
  });
});
