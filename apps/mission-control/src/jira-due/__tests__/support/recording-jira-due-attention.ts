import type { DueWorkItem } from '@dash/integrations-core';

import type { JiraDueAttention } from '#src/jira-due/services/jira-due-attention/jira-due-attention.ts';

export interface RecordedJiraDueReplacement {
  userId: string;
  connectionId: string;
  issues: readonly DueWorkItem[];
  resolveDueBefore: string | null;
}

/** Remembers each replacement a sync asked for, and fails them when told to. */
export class RecordingJiraDueAttention implements JiraDueAttention {
  readonly replacements: RecordedJiraDueReplacement[] = [];
  failure: Error | null = null;

  async replace(props: RecordedJiraDueReplacement): Promise<void> {
    if (this.failure !== null) {
      throw this.failure;
    }
    this.replacements.push(props);
  }
}
