import { describe, expect, it } from 'vitest';
import { PostedReviewLink } from '#lib/pull-view/posted-review-link.ts';

describe('PostedReviewLink', () => {
  it('accepts an https address on github.com', () => {
    expect(
      PostedReviewLink.href(
        'https://github.com/acme-labs/api/pull/405#pullrequestreview-9001',
      ),
    ).toBe('https://github.com/acme-labs/api/pull/405#pullrequestreview-9001');
  });

  it.each([
    'javascript:alert(1)',
    'http://github.com/acme-labs/api/pull/405',
    'https://evil.example/acme-labs/api/pull/405',
    'https://github.com.evil.example/pull/1',
    'data:text/html,<p>hi</p>',
    'not a url',
    '',
  ])('refuses %s', (url) => {
    expect(PostedReviewLink.href(url)).toBeNull();
  });
});
