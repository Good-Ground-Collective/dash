import type { DueWorkItem } from '@dash/integrations-core';

/** Where a Jira connection's due issues are raised for its owner, and cleared once they no longer are. */
export interface JiraDueAttention {
  /**
   * Makes what is open for the connection match `issues`: raises the new ones, refreshes those
   * whose summary or due date changed, and clears the rest. When `resolveDueBefore` is given,
   * the read was cut short and only open issues due before that day are cleared.
   */
  replace(props: {
    userId: string;
    connectionId: string;
    issues: readonly DueWorkItem[];
    resolveDueBefore: string | null;
  }): Promise<void>;
}
