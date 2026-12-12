import { describe, expect, it } from 'vitest';

import { JiraMarkdownLimit } from '#src/contracts/jira-rich-text/jira-markdown-limit.ts';

describe('JiraMarkdownLimit code spans', () => {
  it('keeps a complete span whose text holds a backtick when the cut falls right after it', () => {
    const line = 'xxxxxxxxxx ``a`b`` tail';

    expect(JiraMarkdownLimit.cut({ blocks: [line], limit: 18 })).toBe(
      'xxxxxxxxxx ``a`b``',
    );
  });

  it('drops a span the cut falls inside', () => {
    const line = 'xxxxxxxxxx ``a`b`` tail';

    expect(JiraMarkdownLimit.cut({ blocks: [line], limit: 17 })).toBe(
      'xxxxxxxxxx',
    );
    expect(JiraMarkdownLimit.cut({ blocks: [line], limit: 14 })).toBe(
      'xxxxxxxxxx',
    );
  });

  it('never splits a fence', () => {
    expect(
      JiraMarkdownLimit.cut({ blocks: ['xxxxxxxxxx ``a`` tail'], limit: 12 }),
    ).toBe('xxxxxxxxxx');
  });
});
