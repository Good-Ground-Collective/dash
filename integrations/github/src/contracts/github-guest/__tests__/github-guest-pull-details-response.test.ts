import { describe, expect, it } from 'vitest';

import {
  githubGuestCommentsSchema,
  githubGuestReviewsSchema,
} from '#src/contracts/github-guest/github-guest-pull-details-response.ts';

const url = 'https://github.com/acme/app/pull/7#issuecomment-1';
const comment = {
  html_url: url,
  user: { login: 'alex' },
  body: 'hi',
  created_at: '2026-12-01T10:00:00Z',
};
const review = {
  html_url: url,
  user: { login: 'alex' },
  state: 'APPROVED',
  body: 'hi',
  submitted_at: '2026-12-01T10:00:00Z',
};

describe('githubGuestCommentsSchema body_html', () => {
  it('rejects a comment response without body_html', () => {
    expect(githubGuestCommentsSchema.safeParse([comment]).success).toBe(false);
  });

  it('accepts a null body_html as an empty rendered body', () => {
    const parsed = githubGuestCommentsSchema.parse([
      { ...comment, body_html: null },
    ]);

    expect(parsed[0]?.bodyHtml).toBe('');
  });
});

describe('githubGuestReviewsSchema body_html', () => {
  it('rejects a reviews response without body_html', () => {
    expect(githubGuestReviewsSchema.safeParse([review]).success).toBe(false);
  });

  it('accepts a null body_html as an empty rendered body', () => {
    const parsed = githubGuestReviewsSchema.parse([
      { ...review, body_html: null },
    ]);

    expect(parsed[0]?.bodyHtml).toBe('');
  });
});
