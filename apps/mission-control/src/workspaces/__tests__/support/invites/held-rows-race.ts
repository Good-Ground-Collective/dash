import pg from 'pg';
import { vi } from 'vitest';

import type { Answer } from '#src/workspaces/__tests__/support/invites/invite-deployment.ts';

/** Requests made to overlap: they all wait on rows held locked before any of them can finish. */
export class HeldRowsRace {
  /** Holds the rows `lock` selects until each request is waiting on a lock, then lets them go. */
  static async run(props: {
    serverUrl: string;
    requests: (() => Promise<Answer>)[];
    lock: string;
  }): Promise<Answer[]> {
    const holder = new pg.Client({ connectionString: props.serverUrl });
    await holder.connect();
    try {
      await holder.query('begin');
      await holder.query(props.lock);
      const answers = Promise.all(props.requests.map((request) => request()));

      await vi.waitFor(
        async () => {
          await holder.query('select pg_stat_clear_snapshot()');
          const waiting = await holder.query(
            "select 1 from pg_stat_activity where datname = current_database() and state = 'active' and wait_event_type = 'Lock'",
          );
          if (waiting.rowCount !== props.requests.length) {
            throw new Error('Not every request is waiting yet');
          }
        },
        { timeout: 4000 },
      );
      await holder.query('commit');
      return await answers;
    } finally {
      await holder.end();
    }
  }
}
