import { sql } from 'drizzle-orm';
import { makeSignature } from 'better-auth/crypto';
import { z } from 'zod';
import type { Database } from '#src/platform/services/database/database.ts';
import { IsolationAgentRows } from '#src/workspaces/__tests__/support/isolation/world/isolation-agent-rows.ts';
import { IsolationConnectionRows } from '#src/workspaces/__tests__/support/isolation/world/isolation-connection-rows.ts';
import { IsolationMappingRows } from '#src/workspaces/__tests__/support/isolation/world/isolation-mapping-rows.ts';
import { IsolationWorkRows } from '#src/workspaces/__tests__/support/isolation/world/isolation-work-rows.ts';
import {
  cyId,
  IsolationSide,
} from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';
import type { Person } from '#src/workspaces/__tests__/support/isolation/world/person.ts';

const isolationWorldPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** Tables a background workflow writes. One a member's own call started can finish during a later case, so their rows prove nothing about that case. */
const workflowRecords: ReadonlySet<string> = new Set([
  'briefing',
  'github_sync',
  'objective_sync',
]);

const tablesSchema = z.array(z.object({ name: z.string() }));
const rowsSchema = z.array(z.object({ row: z.string() }));

/**
 * Two workspaces holding a row of every kind. Ada owns only the first, Bea only the second, and Cy
 * owns both with the second active, so a filter on membership alone still shows up.
 */
export class IsolationWorld {
  readonly a = new IsolationSide({ tag: 'a' });
  readonly b = new IsolationSide({ tag: 'b' });
  private readonly database: Database;

  constructor(props: z.input<typeof isolationWorldPropsSchema>) {
    this.database = isolationWorldPropsSchema.parse(props).database;
  }

  /** Empties every table and writes the two workspaces again, or all but `without`, in one transaction so no background job writes between. It deletes rather than truncates, because truncating gives every table new files, and syncing those to disk stalls the other suites on the server. */
  async reset(without?: IsolationSide): Promise<void> {
    const emptied = (await this.tables())
      .map((name) => `delete from "${name}"`)
      .join('; ');
    await this.database.system.transaction(async (transaction) => {
      await transaction.execute(
        sql.raw(
          `set local session_replication_role = replica; ${emptied}; set local session_replication_role = origin`,
        ),
      );
      for (const statement of this.statements(without)) {
        await transaction.execute(sql.raw(statement));
      }
    });
  }

  /** Makes the person's session act in the side's workspace. */
  async activate(person: Person, side: IsolationSide): Promise<void> {
    await this.database.system.execute(
      sql`update session set active_workspace_id = ${side.workspaceId} where token = ${`session-${person}`}`,
    );
  }

  /** Deletes the side's connections, and everything read through them. */
  async disconnect(side: IsolationSide): Promise<void> {
    await this.database.system.execute(
      sql`delete from connection where workspace_id = ${side.workspaceId}`,
    );
  }

  /** Every stored row that names the side, in a stable order. Tables that running workflows record their own progress in are left out, as they change without any request. */
  async held(side: IsolationSide): Promise<string[]> {
    const held: string[] = [];
    for (const table of await this.tables()) {
      if (workflowRecords.has(table)) {
        continue;
      }
      const found = rowsSchema.parse(
        (
          await this.database.system.execute(
            sql.raw(`select t::text as row from "${table}" t`),
          )
        ).rows,
      );
      held.push(
        ...found
          .map(({ row }) => `${table} ${row}`)
          .filter(
            (row) => row.includes(side.marker) || row.includes(side.idPrefix),
          ),
      );
    }
    return held.sort();
  }

  async cookie(props: {
    person: Person;
    name: string;
    secret: string;
  }): Promise<string> {
    const token = `session-${props.person}`;
    const signature = await makeSignature(token, props.secret);
    return `${props.name}=${encodeURIComponent(`${token}.${signature}`)}`;
  }

  private async tables(): Promise<string[]> {
    const found = await this.database.system.execute(
      sql`select tablename as name from pg_tables where schemaname = 'public' order by tablename`,
    );
    return tablesSchema.parse(found.rows).map(({ name }) => name);
  }

  private statements(without?: IsolationSide): string[] {
    const { a, b } = this;
    const sides = [a, b].filter((side) => side !== without);
    return [
      ...this.people(),
      ...sides.flatMap((side) => this.workspace(side)),
      ...this.sessions(sides),
      ...sides.flatMap((side) => [
        ...IsolationConnectionRows.statements(side),
        ...IsolationMappingRows.statements(side),
        ...IsolationAgentRows.statements(side),
        ...IsolationWorkRows.statements(side),
      ]),
      a.rows.insert('account', {
        accountId: '5333',
        providerId: 'github',
        userId: cyId,
      }),
    ];
  }

  private people(): string[] {
    const { a, b } = this;
    return [
      { id: a.ownerId, name: `${a.marker} Ada`, email: `${a.marker}@x.test` },
      { id: b.ownerId, name: `${b.marker} Bea`, email: `${b.marker}@x.test` },
      { id: cyId, name: 'Cy', email: 'cy@x.test' },
    ].map((person) => a.rows.insert('user', person));
  }

  private workspace(side: IsolationSide): string[] {
    const { rows, marker, workspaceId, ownerId } = side;
    return [
      rows.insert('workspace', { id: workspaceId, name: `${marker} works` }),
      ...[ownerId, cyId].map((userId) =>
        rows.insert('workspace_member', { workspaceId, userId, role: 'owner' }),
      ),
      rows.insert('workspace_invite', {
        id: side.id(60),
        workspaceId,
        role: 'member',
        tokenHash: `invite-${marker}`,
        createdBy: ownerId,
        expiresAt: '2030-01-01T00:00:00Z',
      }),
    ];
  }

  private sessions(sides: readonly IsolationSide[]): string[] {
    const { a, b } = this;
    const present = new Set(sides.map(({ workspaceId }) => workspaceId));
    return [
      { person: 'ada', userId: a.ownerId, activeWorkspaceId: a.workspaceId },
      { person: 'bea', userId: b.ownerId, activeWorkspaceId: b.workspaceId },
      { person: 'cy', userId: cyId, activeWorkspaceId: b.workspaceId },
    ]
      .filter(({ activeWorkspaceId }) => present.has(activeWorkspaceId))
      .map(({ person, ...session }) =>
        a.rows.insert('session', {
          ...session,
          token: `session-${person}`,
          expiresAt: '2030-01-01T00:00:00Z',
        }),
      );
  }
}
