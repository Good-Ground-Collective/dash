import { describe, expect, it } from 'vitest';

import { RefusalIssues } from '#src/services/question-refusals/refusal-issues.js';

describe('RefusalIssues', () => {
  it('cuts a message at 500 code units without leaving half of an emoji', () => {
    const message = `${'a'.repeat(499)}😀`;

    const [issue] = RefusalIssues.of({
      reason: 'malformed',
      issues: [{ path: '', message }],
    });

    expect(issue?.message).toBe('a'.repeat(499));
  });

  it('keeps an emoji that ends exactly at the limit', () => {
    const message = `${'a'.repeat(498)}😀`;

    const [issue] = RefusalIssues.of({
      reason: 'malformed',
      issues: [{ path: '', message }],
    });

    expect(issue?.message).toBe(message);
  });
});
