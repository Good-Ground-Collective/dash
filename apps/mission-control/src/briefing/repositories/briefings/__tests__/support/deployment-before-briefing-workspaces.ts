import { sql } from 'drizzle-orm';
import { z } from 'zod';

import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';

/** The people an old deployment holds briefings for, oldest first. */
export const briefedPeople = {
  ada: 'f0000000-0000-4000-8000-000000000001',
  grace: 'f0000000-0000-4000-8000-000000000002',
  linus: 'f0000000-0000-4000-8000-000000000003',
  late: 'f0000000-0000-4000-8000-000000000004',
  loner: 'f0000000-0000-4000-8000-000000000005',
} as const;

export type BriefedPerson = keyof typeof briefedPeople;

const ranAt = '2026-11-20T12:00:00Z';

const upgradedRowSchema = z.object({
  name: z.string(),
  userId: z.uuid().nullable(),
  workspaceId: z.uuid().optional(),
  sections: z.json(),
  paragraphs: z.json(),
  unchanged: z
    .string()
    .describe('Every other column of the run, as the database prints it'),
});

/** A run as stored, apart from the workspace it did not yet have before the upgrade. */
export type StoredRun = z.infer<typeof upgradedRowSchema>;

const deploymentBeforeBriefingWorkspacesPropsSchema = z.object({
  database: z.custom<PostgresDatabase>(),
});

/** A database migrated to the step before briefing runs had a workspace. */
export class DeploymentBeforeBriefingWorkspaces {
  readonly database: PostgresDatabase;

  private constructor(
    props: z.input<typeof deploymentBeforeBriefingWorkspacesPropsSchema>,
  ) {
    this.database =
      deploymentBeforeBriefingWorkspacesPropsSchema.parse(props).database;
  }

  /** Makes the person a member of the workspace, as of `joinedAt` or before any run. */
  async join(props: {
    person: BriefedPerson;
    workspaceId: string;
    joinedAt?: string;
  }): Promise<void> {
    await this.run(
      `insert into workspace_member (workspace_id, user_id, role, created_at) values ('${props.workspaceId}', '${briefedPeople[props.person]}', 'member', '${props.joinedAt ?? '2026-11-01T00:00:00Z'}')`,
    );
  }

  /** A run that started on November 20, read back under `name`. A `null` person is one who was deleted. */
  async addRun(props: {
    name: string;
    person: BriefedPerson | null;
    legacy?: boolean;
  }): Promise<void> {
    const owner =
      props.person === null ? 'null' : `'${briefedPeople[props.person]}'`;
    const text = `'[[{"text":"${props.name}","href":null}]]'`;
    const column = props.legacy === true ? 'paragraphs' : 'sections';

    await this.run(
      `insert into briefing (user_id, trigger, status, started_at, finished_at, model, cost_micro_usd, ${column}) values (${owner}, 'manual', 'succeeded', '${ranAt}', '${ranAt}', '${props.name}', 1000, ${text})`,
    );
  }

  /** Adds every case, upgrades, and answers the runs before and after with the month's spend before. */
  async upgradeEveryCase(props: {
    founding: string;
    older: string;
    newer: string;
  }): Promise<{
    before: Record<string, StoredRun>;
    after: Record<string, StoredRun>;
    spent: number;
  }> {
    await this.addEveryCase(props);
    const before = await this.runs();
    const spent = await this.monthSpend();

    await this.upgrade();
    return { before, after: await this.runs(), spent };
  }

  async upgrade(): Promise<void> {
    await this.database.migrate({ migrationsFolder: MigrationsFolder.path() });
  }

  /** Every run by name. `workspaceId` is absent before the upgrade. */
  async runs(): Promise<Record<string, StoredRun>> {
    const { rows } = await this.database.orm.execute(
      sql`select model as "name", user_id as "userId", to_jsonb(briefing) ->> 'workspace_id' as "workspaceId", sections, paragraphs, (to_jsonb(briefing) - '{workspace_id,user_id,sections,paragraphs}'::text[])::text as "unchanged" from briefing`,
    );
    return Object.fromEntries(
      rows.map((row) => {
        const stored = upgradedRowSchema.parse({
          ...row,
          workspaceId: row['workspaceId'] ?? undefined,
        });
        return [stored.name, stored];
      }),
    );
  }

  /** Micro-USD spent by the runs of the month they started in. */
  async monthSpend(): Promise<number> {
    const { rows } = await this.database.orm.execute(
      sql`select coalesce(sum(cost_micro_usd), 0)::int as "spent" from briefing where started_at >= '2026-11-01T00:00:00Z'`,
    );
    return z.object({ spent: z.number() }).parse(rows[0]).spent;
  }

  async workspaceIds(): Promise<string[]> {
    const { rows } = await this.database.orm.execute(
      sql`select id from workspace order by id`,
    );
    return rows.map((row) => z.object({ id: z.uuid() }).parse(row).id);
  }

  async memberships(): Promise<unknown[]> {
    const { rows } = await this.database.orm.execute(
      sql`select workspace_id as "workspaceId", user_id as "userId", role from workspace_member order by user_id`,
    );
    return rows;
  }

  /**
   * A run for each way a workspace is chosen: Ada joined `founding` after her run and was in
   * `older` before it; Grace is in `older` and `newer`; Linus joined `older` after his run and
   * `newer` as it started; `late` joined after theirs; the loner is nowhere; and one run's person
   * was deleted.
   */
  private async addEveryCase(props: {
    founding: string;
    older: string;
    newer: string;
  }): Promise<void> {
    const { founding, older, newer } = props;
    await this.join({ person: 'ada', workspaceId: older });
    await this.join({
      person: 'ada',
      workspaceId: founding,
      joinedAt: '2026-11-25T00:00:00Z',
    });
    await this.join({ person: 'grace', workspaceId: newer });
    await this.join({ person: 'grace', workspaceId: older });
    await this.join({
      person: 'linus',
      workspaceId: older,
      joinedAt: '2026-11-21T00:00:00Z',
    });
    await this.join({
      person: 'linus',
      workspaceId: newer,
      joinedAt: '2026-11-20T12:00:00Z',
    });
    await this.join({
      person: 'late',
      workspaceId: older,
      joinedAt: '2026-11-21T00:00:00Z',
    });
    await this.addRun({ name: 'foundingMember', person: 'ada' });
    await this.addRun({ name: 'twoElsewhere', person: 'grace' });
    await this.addRun({ name: 'joinedOneLater', person: 'linus' });
    await this.addRun({ name: 'joinedOnlyLater', person: 'late' });
    await this.addRun({
      name: 'inNoWorkspace',
      person: 'loner',
      legacy: true,
    });
    await this.addRun({ name: 'deletedPerson', person: null });
  }

  private async run(statement: string): Promise<void> {
    await this.database.orm.execute(sql.raw(statement));
  }

  /** A database before the migration holding the people and the named workspaces. */
  static async open(props: {
    serverUrl: string;
    name: string;
    workspaces: readonly { id: string; createdAt: string }[];
  }): Promise<DeploymentBeforeBriefingWorkspaces> {
    const deployment = new DeploymentBeforeBriefingWorkspaces({
      database: await DatabaseBeforeMigration.create({
        serverUrl: props.serverUrl,
        name: props.name,
        migration: 'briefing_workspaces',
      }),
    });
    for (const [name, id] of Object.entries(briefedPeople)) {
      await deployment.run(
        `insert into "user" (id, name, email, kind, created_at) values ('${id}', '${name}', '${name}@example.com', 'user', '2026-01-0${id.slice(-1)}T00:00:00Z')`,
      );
    }
    for (const { id, createdAt } of props.workspaces) {
      await deployment.run(
        `insert into workspace (id, name, created_at) values ('${id}', 'Team', '${createdAt}')`,
      );
    }
    return deployment;
  }
}
