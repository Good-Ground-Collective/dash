import type { DueWork, DueWorkReader } from '@dash/integrations-core';

export const syntheticIssue = {
  overdue: {
    key: 'DL-10',
    title: 'Draft the synthetic report',
    url: 'https://example.atlassian.net/browse/DL-10',
    dueDate: '2026-11-27',
  },
  thisWeek: {
    key: 'DL-11',
    title: 'Review the synthetic plan',
    url: 'https://example.atlassian.net/browse/DL-11',
    dueDate: '2026-12-03',
  },
} as const;

/** A due-work reader that answers what the test set, or fails with what it set, and counts its reads. */
export class ScriptedDueWorkReader implements DueWorkReader {
  readonly reads: { site: string; email: string; token: string }[] = [];
  work: DueWork = { items: [], truncated: false };
  failure: Error | null = null;

  async read(props: {
    site: string;
    email: string;
    token: string;
  }): Promise<DueWork> {
    this.reads.push(props);
    if (this.failure !== null) {
      throw this.failure;
    }
    return this.work;
  }
}
