import { describe, expect, it } from 'vitest';

import { pullRequestReviewSubmissionSchema } from '#src/contracts/pull-request-review/pull-request-review-records.ts';

const submission = {
  accessToken: 'ghu_ada_example',
  repository: 'acme-labs/api',
  number: 7,
  event: 'APPROVE',
  commitSha: 'a'.repeat(40),
};

describe('pullRequestReviewSubmissionSchema', () => {
  it('takes an approval without a body', () => {
    expect(
      pullRequestReviewSubmissionSchema.safeParse(submission).success,
    ).toBe(true);
  });

  it.each([
    { name: 'a missing event', change: { event: undefined } },
    { name: 'a blank comment', change: { event: 'COMMENT', body: ' \n' } },
    {
      name: 'no body to request changes',
      change: { event: 'REQUEST_CHANGES' },
    },
    {
      name: 'a body over 65,536 characters',
      change: { body: 'x'.repeat(65_537) },
    },
    { name: 'a short commit hash', change: { commitSha: 'a'.repeat(39) } },
    { name: 'an uppercase commit hash', change: { commitSha: 'A'.repeat(40) } },
  ])('refuses $name', ({ change }) => {
    expect(
      pullRequestReviewSubmissionSchema.safeParse({ ...submission, ...change })
        .success,
    ).toBe(false);
  });
});
