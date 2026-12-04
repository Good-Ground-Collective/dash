import type { GuestPullRequestReviewSubmission } from '@dash/integrations-core';
import { expect } from 'vitest';
import { z } from 'zod';

import {
  FakeGuestGithub,
  type GuestJson,
  type GuestReply,
} from '#src/__tests__/support/fake-guest-github.ts';
import { GithubGuestReviewWriter } from '#src/services/github-guest/github-guest-review-writer.ts';

export const reviewPath = '/repos/acme-widgets/storefront/pulls/7/reviews';
export const headSha = 'a'.repeat(40);
export const submission: GuestPullRequestReviewSubmission = {
  connectionId: '5b0e4d1c-0000-4000-8000-000000000001',
  token: 'ghp_ada_example',
  repository: 'acme-widgets/storefront',
  number: 7,
  event: 'APPROVE',
  commitSha: headSha,
};
export const postedReview = {
  id: 90_001,
  state: 'APPROVED',
  html_url: 'https://github.com/acme-widgets/storefront/pull/7#r90001',
  submitted_at: '2026-12-03T09:30:00Z',
};

const guestReplySchema = z.object({
  status: z.number().optional(),
  headers: z.record(z.string(), z.string()).optional(),
  body: z.custom<GuestJson>((value) => value !== undefined),
});

const fakeGuestReviewsPropsSchema = z.object({
  reply: z.custom<GuestReply>(
    (value) => guestReplySchema.safeParse(value).success,
  ),
});

/** Stands in for GitHub's review endpoint behind the guest transport, answering every post the same way. */
export class FakeGuestReviews {
  readonly github: FakeGuestGithub;
  readonly writer: GithubGuestReviewWriter;

  constructor(props: z.input<typeof fakeGuestReviewsPropsSchema>) {
    const { reply } = fakeGuestReviewsPropsSchema.parse(props);
    this.github = new FakeGuestGithub().on({
      method: 'POST',
      path: reviewPath,
      reply,
    });
    this.writer = new GithubGuestReviewWriter({
      transport: this.github.transport,
    });
  }

  /** What the post rejects with when GitHub answers `status`, after exactly one post. */
  static async failureOf(
    status: number,
    body: GuestJson,
    headers: Record<string, string> = {},
  ): Promise<Error> {
    const reviews = new FakeGuestReviews({
      reply: { status, body, headers },
    });
    const failure = await reviews.writer.submit(submission).then(
      () => null,
      (error: Error) => error,
    );
    if (failure === null) {
      throw new Error('The post was expected to be refused');
    }
    expect(reviews.github.calls).toHaveLength(1);
    return failure;
  }
}
