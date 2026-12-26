import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type { InviteDeployment } from '#src/workspaces/__tests__/support/invites/invite-deployment.ts';
import { SeededWorkspaceData } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-workspace-data.ts';
import { tableScopes } from '#src/workspaces/definitions/table-scopes/table-scopes.ts';

const memberId = '00000000-0000-4000-8000-00000000000b';

/**
 * Workspace tables the seed leaves out. A person has one `task_settings` row in the whole
 * deployment until it is kept per workspace; deleting a workspace only clears its bench from it.
 */
const unseeded = ['task_settings'];

/** A person's own rows outlive a workspace: their Claude tokens, and their sessions and phones, which then point at none. */
const survivors = ['claude_token', 'session', 'device_token'];

/** Deleting a workspace over Postgres, with every workspace table filled. */
export class WorkspaceDeletionCases {
  static define(deployment: () => InviteDeployment): void {
    describe('deleting a workspace', () => {
      it('leaves nothing of it behind and every row of another workspace as it was', async () => {
        const { database } = deployment();
        const run = async (statements: string[]) => {
          for (const statement of statements) {
            await database.orm.execute(sql.raw(statement));
          }
        };
        const contents = () => WorkspaceDeletionCases.contents(deployment());
        const ownerId = await deployment().personId('ada@example.com');
        await database.orm
          .insert(userTable)
          .values({ id: memberId, name: 'Linus', email: 'linus@example.com' });
        const kept = new SeededWorkspaceData({ tag: 'b', ownerId, memberId });
        const doomed = new SeededWorkspaceData({ tag: 'a', ownerId, memberId });
        await run(kept.statements());
        const before = await contents();
        await run(doomed.statements());
        const filled = await contents();
        const scoped = Object.entries(tableScopes)
          .filter(([, { kind }]) => kind !== 'personal' && kind !== 'system')
          .map(([table]) => table);
        expect(
          scoped.filter(
            (table) => filled[table]!.length === before[table]!.length,
          ),
        ).toEqual(unseeded);

        const answer = await deployment().call({
          method: 'DELETE',
          url: `/api/workspaces/${doomed.workspaceId}`,
          browser: deployment().ada,
        });

        expect(answer).toEqual({ statusCode: 204, body: null });
        const after = await contents();
        for (const table of Object.keys(tableScopes)) {
          if (!survivors.includes(table)) {
            expect({ table, rows: after[table] }).toEqual({
              table,
              rows: before[table],
            });
          }
        }
        const places = await database.orm.execute(
          sql`select active_workspace_id as "activeWorkspaceId" from session where token = 'session-a'
              union all select active_workspace_id from device_token where token_hash = 'device-a'`,
        );
        expect(places.rows).toEqual([
          { activeWorkspaceId: null },
          { activeWorkspaceId: null },
        ]);
      });
    });
  }

  /** Every row of every table, by table, in an order that doesn't depend on when it was written. */
  private static async contents(
    deployment: InviteDeployment,
  ): Promise<Record<string, unknown[]>> {
    const contents: Record<string, unknown[]> = {};
    for (const table of Object.keys(tableScopes)) {
      const { rows } = await deployment.database.orm.execute(
        sql`select to_jsonb(held)::text as "row" from ${sql.identifier(table)} as held order by 1`,
      );
      contents[table] = rows;
    }
    return contents;
  }
}
