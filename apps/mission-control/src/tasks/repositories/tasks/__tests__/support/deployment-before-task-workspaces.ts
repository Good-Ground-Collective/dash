import { inject } from 'vitest';
import { z } from 'zod';

import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');

export const ada = 'f0000000-0000-4000-8000-0000000000a1';
export const grace = 'f0000000-0000-4000-8000-0000000000a2';
export const linus = 'f0000000-0000-4000-8000-0000000000a3';
export const older = 'f0000000-0000-4000-8000-00000000000b';
export const newer = 'f0000000-0000-4000-8000-00000000000a';
/** A bench in the `newer` workspace. */
export const forge = 'f0000000-0000-4000-8000-0000000000f1';
/** A bench in the `older` workspace. */
export const anvil = 'f0000000-0000-4000-8000-0000000000f2';

const deploymentPropsSchema = z.object({
  database: z.custom<PostgresDatabase>(),
});

interface StoredThread {
  id: number;
  ownerUserId: string;
}

interface StoredTask {
  id: number;
  threadId: number;
  ownerUserId: string;
  /** Null for a task whose bench was removed. */
  benchId: string | null;
  state: 'queued' | 'done';
  /** The day of January 2026 it was queued. */
  day: number;
}

/** A database migrated to the step before tasks and threads had a workspace, holding people and whatever a test stores. */
export class DeploymentBeforeTaskWorkspaces {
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

  /**
   * Upgrades to just before links had to stay inside a workspace. The threads these tests store ran
   * on benches of two workspaces, so some of their tasks end up naming a bench of another one,
   * which that upgrade refuses.
   */
  async upgrade(): Promise<void> {
    await DatabaseBeforeMigration.upgrade(
      this.database,
      'same_workspace_foreign_keys',
    );
  }

  async workspace(id: string, createdAt: string): Promise<void> {
    await this.run([
      `insert into workspace (id, name, created_at) values ('${id}', 'Team', '${createdAt}')`,
    ]);
  }

  async member(
    workspaceId: string,
    userId: string,
    createdAt: string,
  ): Promise<void> {
    await this.run([
      `insert into workspace_member (workspace_id, user_id, role, created_at) values ('${workspaceId}', '${userId}', 'member', '${createdAt}')`,
    ]);
  }

  async threads(threads: readonly StoredThread[]): Promise<void> {
    await this.run(
      threads.map(
        ({ id, ownerUserId }) =>
          `insert into research_thread (id, owner_user_id, title) values ('${DeploymentBeforeTaskWorkspaces.threadId(id)}', '${ownerUserId}', 'Thread ${id}')`,
      ),
    );
  }

  async tasks(tasks: readonly StoredTask[]): Promise<void> {
    await this.run(
      tasks.map(
        (task) =>
          `insert into task (id, thread_id, origin, owner_user_id, service_profile_id, bench_name, kind, question, state, queued_at) values ('${DeploymentBeforeTaskWorkspaces.taskId(task.id)}', '${DeploymentBeforeTaskWorkspaces.threadId(task.threadId)}', 'new', '${task.ownerUserId}', ${task.benchId === null ? 'null' : `'${task.benchId}'`}, 'bench', 'chat', 'Why?', '${task.state}', '2026-01-${String(task.day).padStart(2, '0')}')`,
      ),
    );
  }

  /** A transcript line, a waiting message and an image for the task. */
  async children(taskId: number, ownerUserId: string): Promise<void> {
    const id = DeploymentBeforeTaskWorkspaces.taskId(taskId);
    await this.run([
      `insert into task_transcript_entry (task_id, seq, role, text) values ('${id}', 1, 'owner', 'Hi')`,
      `insert into task_chat_message (task_id, seq, text) values ('${id}', 1, 'Hi')`,
      `insert into task_image (owner_user_id, task_id, sha256, media_type, bytes, object_key) values ('${ownerUserId}', '${id}', 'abc', 'image/png', 1, 'key')`,
    ]);
  }

  /** Workspaces of which the founding one is the youngest, Ada and Grace in two each, and Linus in none. */
  async storePeople(): Promise<void> {
    await this.workspace(older, '2026-01-01T00:00:00Z');
    await this.workspace(newer, '2026-02-01T00:00:00Z');
    await this.workspace(foundingWorkspaceId, '2026-03-01T00:00:00Z');
    await this.member(older, ada, '2026-01-01T00:00:00Z');
    await this.member(foundingWorkspaceId, ada, '2026-03-01T00:00:00Z');
    await this.member(newer, grace, '2026-02-01T00:00:00Z');
    await this.member(older, grace, '2026-03-01T00:00:00Z');
    await this.storeBenches();
  }

  private async storeBenches(): Promise<void> {
    await this.run(
      [
        { id: forge, workspaceId: newer, name: 'forge' },
        { id: anvil, workspaceId: older, name: 'anvil' },
      ].flatMap(({ id, workspaceId, name }) => [
        `insert into "user" (id, name, email, kind) values ('${id}', '${name}', '${name}@example.com', 'service')`,
        `insert into service_profile (principal_id, owner_user_id, workspace_id, bench_id, description) values ('${id}', '${ada}', '${workspaceId}', '${name}', 'A bench')`,
      ]),
    );
  }

  static threadId(suffix: number): string {
    return `f2000000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
  }

  static taskId(suffix: number): string {
    return `f3000000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
  }

  static async create(name: string): Promise<DeploymentBeforeTaskWorkspaces> {
    const database = await DatabaseBeforeMigration.create({
      serverUrl: databaseUrl ?? '',
      name,
      migration: 'task_workspaces',
    });
    const deployment = new DeploymentBeforeTaskWorkspaces({ database });

    await deployment.run([
      `insert into "user" (id, name, email, kind, created_at) values ('${ada}', 'Ada', 'ada@example.com', 'user', '2026-01-01'), ('${grace}', 'Grace', 'grace@example.com', 'user', '2026-01-02'), ('${linus}', 'Linus', 'linus@example.com', 'user', '2026-01-03')`,
    ]);
    return deployment;
  }
}
