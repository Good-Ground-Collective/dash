import { inject } from 'vitest';
import { z } from 'zod';

import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');

export const ada = 'f0000000-0000-4000-8000-0000000000a1';
export const grace = 'f0000000-0000-4000-8000-0000000000a2';
export const linus = 'f0000000-0000-4000-8000-0000000000a3';
const forge = 'f0000000-0000-4000-8000-0000000000f1';
export const older = 'f0000000-0000-4000-8000-00000000000b';
export const newer = 'f0000000-0000-4000-8000-00000000000a';

export const longName = 'n'.repeat(100);
export const emojiName = '🤖'.repeat(50);

const deploymentPropsSchema = z.object({
  database: z.custom<PostgresDatabase>(),
});

interface StoredAgent {
  id: number;
  name: string;
  ownerUserId?: string;
  createdAt?: string;
  archived?: boolean;
}

/** A database migrated to the step before agent profiles had a workspace, holding people and whatever a test stores. */
export class DeploymentBeforeAgentWorkspaces {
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

  async store(agents: readonly StoredAgent[]): Promise<void> {
    await this.run(
      agents.map(
        (agent) =>
          `insert into agent_profile (id, owner_user_id, name, created_at, archived_at) values ('${DeploymentBeforeAgentWorkspaces.agentId(agent.id)}', '${agent.ownerUserId ?? ada}', '${agent.name}', '${agent.createdAt ?? '2026-01-01T00:00:00Z'}', ${agent.archived === true ? 'now()' : 'null'})`,
      ),
    );
  }

  async workspace(id: string, createdAt: string): Promise<void> {
    await this.run([
      `insert into workspace (id, name, created_at) values ('${id}', 'Team', '${createdAt}')`,
    ]);
  }

  async member(props: {
    workspaceId: string;
    userId: string;
    createdAt: string;
  }): Promise<void> {
    await this.run([
      `insert into workspace_member (workspace_id, user_id, role, created_at) values ('${props.workspaceId}', '${props.userId}', 'member', '${props.createdAt}')`,
    ]);
  }

  async upgrade(): Promise<void> {
    await this.database.migrate({ migrationsFolder: MigrationsFolder.path() });
  }

  /** Each agent's workspace and name, in the order of their ids. */
  agents(): Promise<unknown[]> {
    return this.rows(
      `select id, workspace_id as "workspaceId", name from agent_profile order by id`,
    );
  }

  /** Agents placed by each rule, the first with a bench, a GitHub App and a lent token. */
  async storeAgentsOfEveryKind(): Promise<void> {
    await this.workspace(older, '2026-01-01T00:00:00Z');
    await this.workspace(newer, '2026-02-01T00:00:00Z');
    await this.workspace(foundingWorkspaceId, '2026-03-01T00:00:00Z');
    await this.member({
      workspaceId: older,
      userId: ada,
      createdAt: '2026-01-01T00:00:00Z',
    });
    await this.member({
      workspaceId: foundingWorkspaceId,
      userId: ada,
      createdAt: '2026-03-01T00:00:00Z',
    });
    await this.member({
      workspaceId: newer,
      userId: grace,
      createdAt: '2026-02-01T00:00:00Z',
    });
    await this.member({
      workspaceId: older,
      userId: grace,
      createdAt: '2026-03-01T00:00:00Z',
    });
    await this.store([
      { id: 1, name: 'Benched' },
      { id: 2, name: 'Founding' },
      { id: 3, name: 'Oldest membership', ownerUserId: grace },
      { id: 4, name: 'No membership', ownerUserId: linus },
    ]);
    await this.run([
      `insert into "user" (id, name, email, kind) values ('${forge}', 'Forge', 'forge@example.com', 'service')`,
      `insert into service_profile (principal_id, owner_user_id, workspace_id, bench_id, description) values ('${forge}', '${ada}', '${newer}', 'forge', 'A bench')`,
      `insert into agent_profile_bench (agent_profile_id, bench_id, is_default) values ('${DeploymentBeforeAgentWorkspaces.agentId(1)}', '${forge}', true)`,
      `insert into agent_github_app (agent_profile_id, app_id, slug, installation_id, bot_login, sealed_private_key, checked_at, updated_at) values ('${DeploymentBeforeAgentWorkspaces.agentId(1)}', '1', 'app', '2', 'app[bot]', 'sealed', now(), now())`,
      `insert into claude_token (id, owner_user_id, label, sealed_token, last_four) values ('${DeploymentBeforeAgentWorkspaces.agentId(9)}', '${ada}', 'Laptop', 'sealed', 'AAAA')`,
      `insert into claude_token_loan (claude_token_id, agent_profile_id) values ('${DeploymentBeforeAgentWorkspaces.agentId(9)}', '${DeploymentBeforeAgentWorkspaces.agentId(1)}')`,
    ]);
  }

  /** Names that clash once their agents share a workspace, and one that doesn't. */
  async storeClashingNames(): Promise<void> {
    await this.workspace(foundingWorkspaceId, '2026-01-01T00:00:00Z');
    await this.workspace(older, '2026-01-01T00:00:00Z');
    for (const [userId, workspaceId] of [
      [ada, foundingWorkspaceId],
      [grace, foundingWorkspaceId],
      [linus, older],
    ] as const) {
      await this.member({
        workspaceId,
        userId,
        createdAt: '2026-01-01T00:00:00Z',
      });
    }
    await this.store([
      { id: 1, name: 'Scout', archived: true, createdAt: '2025-01-01' },
      {
        id: 2,
        name: 'scout',
        ownerUserId: grace,
        createdAt: '2026-01-02',
      },
      { id: 3, name: 'SCOUT (2)', createdAt: '2026-01-03' },
      { id: 4, name: 'Scout', ownerUserId: linus },
      { id: 5, name: longName },
      { id: 6, name: longName, ownerUserId: grace, createdAt: '2026-01-02' },
      { id: 7, name: emojiName },
      { id: 8, name: emojiName, ownerUserId: grace, createdAt: '2026-01-02' },
      { id: 9, name: 'Fixer', createdAt: '2026-01-01' },
    ]);
    await this.store([
      {
        id: 10,
        name: 'fixer',
        ownerUserId: grace,
        createdAt: '2026-01-01',
      },
    ]);
  }

  static agentId(suffix: number): string {
    return `f1000000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
  }

  static async create(name: string): Promise<DeploymentBeforeAgentWorkspaces> {
    const database = await DatabaseBeforeMigration.create({
      serverUrl: databaseUrl ?? '',
      name,
      migration: 'agent_profile_workspace',
    });
    const deployment = new DeploymentBeforeAgentWorkspaces({ database });

    await deployment.run([
      `insert into "user" (id, name, email, kind, created_at) values ('${ada}', 'Ada', 'ada@example.com', 'user', '2026-01-01'), ('${grace}', 'Grace', 'grace@example.com', 'user', '2026-01-02'), ('${linus}', 'Linus', 'linus@example.com', 'user', '2026-01-03')`,
    ]);
    return deployment;
  }
}
