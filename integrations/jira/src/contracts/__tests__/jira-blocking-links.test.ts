import { describe, expect, it } from 'vitest';

import { JiraBlockingLinks } from '#src/contracts/jira-blocking-links.ts';
import { jiraIssueSchema } from '#src/contracts/jira-search-response.ts';

const blocks = {
  name: 'Blocks',
  inward: 'is blocked by',
  outward: 'blocks',
};
const renamed = {
  name: 'Gating',
  inward: 'Is Blocked By',
  outward: 'gates',
};
const relates = {
  name: 'Relates',
  inward: 'relates to',
  outward: 'relates to',
};

class LinkedIssues {
  static end(id: string) {
    return {
      id,
      key: `DL-${id}`,
      fields: { issuetype: { name: 'Task' } },
    };
  }

  static withLinks(issuelinks: readonly object[]) {
    return jiraIssueSchema.parse({
      id: '1',
      key: 'DL-1',
      fields: {
        summary: 'Linked',
        issuetype: { name: 'Task' },
        status: { name: 'To Do', statusCategory: { key: 'new' } },
        updated: '2026-11-01T08:00:00.000+0000',
        issuelinks,
      },
    });
  }
}

describe('JiraBlockingLinks', () => {
  it.each([
    ['a Blocks link', blocks],
    ['a Blocks link with other wording', { ...relates, name: 'BLOCKS' }],
    ['a renamed type with inward “is blocked by”', renamed],
  ])('takes the inward issue of %s as a blocker', (_, type) => {
    const issue = LinkedIssues.withLinks([
      { type, inwardIssue: LinkedIssues.end('2') },
    ]);

    expect(JiraBlockingLinks.blockersOf(issue)).toEqual(['2']);
  });

  it('takes no blocker from a link of a non-blocking type', () => {
    const issue = LinkedIssues.withLinks([
      { type: relates, inwardIssue: LinkedIssues.end('2') },
    ]);

    expect(JiraBlockingLinks.blockersOf(issue)).toEqual([]);
  });

  it('takes no blocker from the outward issue, which this one blocks', () => {
    const issue = LinkedIssues.withLinks([
      { type: blocks, outwardIssue: LinkedIssues.end('2') },
      { type: blocks, inwardIssue: LinkedIssues.end('3') },
    ]);

    expect(JiraBlockingLinks.blockersOf(issue)).toEqual(['3']);
  });

  it('names a blocker once when two blocking links reach it', () => {
    const issue = LinkedIssues.withLinks([
      { type: blocks, inwardIssue: LinkedIssues.end('2') },
      { type: renamed, inwardIssue: LinkedIssues.end('2') },
    ]);

    expect(JiraBlockingLinks.blockersOf(issue)).toEqual(['2']);
  });
});
