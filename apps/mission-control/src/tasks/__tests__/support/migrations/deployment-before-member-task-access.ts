import { inject } from 'vitest';
import { z } from 'zod';

import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';

const databaseUrl = inject('databaseUrl');

export const ada = 'f0000000-0000-4000-8000-0000000000a1';
export const grace = 'f0000000-0000-4000-8000-0000000000a2';
export const home = 'f0000000-0000-4000-8000-00000000000a';
export const away = 'f0000000-0000-4000-8000-00000000000b';
/** A bench Ada paired in `home`. */
export const forge = 'f0000000-0000-4000-8000-0000000000f1';
/** A bench Ada paired in `away`. */
export const anvil = 'f0000000-0000-4000-8000-0000000000f2';

const deploymentPropsSchema = z.object({
  database: z.custom<PostgresDatabase>(),
});

interface StoredBenchLimits {
  ownerUserId: string;
  benchId: string;
  /** Tells one person's row from another's. */
  minutes: number;
  /** The day of January 2026 it was saved. */
  day: number;
}

/** A database migrated to the step before members shared tasks, holding Ada, Grace and whatever a test stores. */
export class DeploymentBeforeMemberTaskAccess {
  readonly database: PostgresDatabase;

  private constructor(props: z.input<typeof deploymentPropsSchema>) {
    this.database = deploymentPropsSchema.parse(props).database;
  }

  async rows(query: string): Promise<unknown[]> {
    const result = await this.database.system.execute(query);
    return result.rows;
  }

  async run(statements: readonly string[]): Promise<void> {
    for (const statement of statements) {
      await this.database.system.execute(statement);
    }
  }

  async upgrade(): Promise<void> {
    await this.database.migrate({ migrationsFolder: MigrationsFolder.path() });
  }

  /** The two workspaces, with a bench of Ada's in each. */
  async storeBenches(): Promise<void> {
    await this.run(
      [
        { workspaceId: home, benchId: forge, name: 'forge' },
        { workspaceId: away, benchId: anvil, name: 'anvil' },
      ].flatMap(({ workspaceId, benchId, name }) => [
        `insert into workspace (id, name) values ('${workspaceId}', '${name} team')`,
        `insert into "user" (id, name, email, kind) values ('${benchId}', '${name}', '${name}@example.com', 'service')`,
        `insert into service_profile (principal_id, owner_user_id, workspace_id, bench_id, description) values ('${benchId}', '${ada}', '${workspaceId}', '${name}', 'A bench')`,
      ]),
    );
  }

  async benchLimits(rows: readonly StoredBenchLimits[]): Promise<void> {
    await this.run(
      rows.map(
        (row) =>
          `insert into task_bench_settings (owner_user_id, bench_id, task_time_limit_minutes, chat_silence_limit_minutes, chat_idle_timeout_minutes, updated_at) values ('${row.ownerUserId}', '${row.benchId}', ${row.minutes}, 60, 15, '2026-01-${String(row.day).padStart(2, '0')}')`,
      ),
    );
  }

  async defaultBench(
    ownerUserId: string,
    benchId: string | null,
  ): Promise<void> {
    await this.run([
      `insert into task_settings (owner_user_id, default_bench_id) values ('${ownerUserId}', ${benchId === null ? 'null' : `'${benchId}'`})`,
    ]);
  }

  /** A task Ada started on `forge`, with a message waiting in it. */
  async chatWithMessage(): Promise<void> {
    const threadId = 'f2000000-0000-4000-8000-000000000001';
    const taskId = 'f3000000-0000-4000-8000-000000000001';
    await this.run([
      `insert into research_thread (id, owner_user_id, workspace_id, title) values ('${threadId}', '${ada}', '${home}', 'Thread')`,
      `insert into task (id, thread_id, origin, owner_user_id, workspace_id, service_profile_id, bench_name, kind, question, state) values ('${taskId}', '${threadId}', 'new', '${ada}', '${home}', '${forge}', 'forge', 'chat', 'Why?', 'queued')`,
      `insert into task_chat_message (task_id, seq, text) values ('${taskId}', 1, 'Hi')`,
    ]);
  }

  static async create(name: string): Promise<DeploymentBeforeMemberTaskAccess> {
    const database = await DatabaseBeforeMigration.create({
      serverUrl: databaseUrl ?? '',
      name,
      migration: 'member_task_access',
    });
    const deployment = new DeploymentBeforeMemberTaskAccess({ database });

    await deployment.run([
      `insert into "user" (id, name, email, kind) values ('${ada}', 'Ada', 'ada@example.com', 'user'), ('${grace}', 'Grace', 'grace@example.com', 'user')`,
    ]);
    return deployment;
  }
}
