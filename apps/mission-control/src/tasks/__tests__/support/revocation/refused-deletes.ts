import { sql } from 'drizzle-orm';

import type { RevocationWorld } from '#src/tasks/__tests__/support/revocation/revocation-world.ts';

/**
 * Has Postgres refuse to commit a delete from `table`, after the delete and everything written with
 * it have run, until what this answers is called.
 */
export class RefusedDeletes {
  static async on(
    world: RevocationWorld,
    table:
      | 'claude_token'
      | 'claude_token_loan'
      | 'linked_account'
      | 'agent_github_app',
  ): Promise<() => Promise<void>> {
    const { system } = world.store.database;
    const trigger = sql.raw(`drop trigger if exists refuse_delete on ${table}`);
    await system.execute(
      sql`create or replace function refuse_delete() returns trigger language plpgsql as $$ begin raise exception 'delete refused'; end $$`,
    );
    await system.execute(trigger);
    await system.execute(
      sql.raw(
        `create constraint trigger refuse_delete after delete on ${table} deferrable initially deferred for each row execute function refuse_delete()`,
      ),
    );
    return async () => {
      await system.execute(trigger);
    };
  }
}
