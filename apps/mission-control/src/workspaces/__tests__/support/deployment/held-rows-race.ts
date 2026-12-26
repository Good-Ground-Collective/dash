import pg from 'pg';
import { vi } from 'vitest';

import type { Answer } from '#src/workspaces/__tests__/support/invites/invite-deployment.ts';

/** Requests made to overlap: they all wait on rows held locked before any of them can finish. */
export class HeldRowsRace {
  /**
   * Holds what `lock` takes until each request is waiting on a lock, then lets them go. With
   * `inTurn`, each request starts only once the one before it is waiting.
   */
  static async run(props: {
    serverUrl: string;
    requests: (() => Promise<Answer>)[];
    lock: string;
    inTurn?: boolean;
  }): Promise<Answer[]> {
    const { requests } = props;
    const holder = new pg.Client({ connectionString: props.serverUrl });
    await holder.connect();
    try {
      await holder.query('begin');
      await holder.query(props.lock);

      const started: Promise<Answer>[] = [];
      for (const request of requests) {
        started.push(request());
        if (props.inTurn === true) {
          await HeldRowsRace.waiting(holder, started.length);
        }
      }
      const answers = Promise.all(started);
      await HeldRowsRace.waiting(holder, requests.length);

      await holder.query('commit');
      return await answers;
    } finally {
      await holder.end();
    }
  }

  private static async waiting(
    holder: pg.Client,
    count: number,
  ): Promise<void> {
    await vi.waitFor(
      async () => {
        await holder.query('select pg_stat_clear_snapshot()');
        const waiting = await holder.query(
          "select 1 from pg_stat_activity where datname = current_database() and state = 'active' and wait_event_type = 'Lock'",
        );
        if (waiting.rowCount !== count) {
          throw new Error('Not every request is waiting yet');
        }
      },
      { timeout: 4000 },
    );
  }
}
