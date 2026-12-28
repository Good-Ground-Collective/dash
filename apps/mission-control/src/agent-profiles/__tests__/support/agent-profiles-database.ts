import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { SeededFoundingWorkspace } from '#src/workspaces/__tests__/support/seeded-founding-workspace.ts';
import { and, eq } from 'drizzle-orm';
import pg from 'pg';
import { z } from 'zod';

import {
  agentProfilePeople,
  otherAgentWorkspaceId,
} from '#src/agent-profiles/__tests__/support/agent-profile-fixtures.ts';
import { DrizzleAgentProfileBenchRepository } from '#src/agent-profiles/repositories/agent-profile-benches/agent-profile-bench-repository.ts';
import { DrizzleAgentProfileRepository } from '#src/agent-profiles/repositories/agent-profiles/agent-profile-repository.ts';
import { DrizzleClaudeTokenLoanRepository } from '#src/agent-profiles/repositories/claude-token-loans/claude-token-loan-repository.ts';
import { DrizzleClaudeTokenRepository } from '#src/agent-profiles/repositories/claude-tokens/claude-token-repository.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { DrizzleServicePrincipalRepository } from '#src/auth/repositories/service-principals/service-principal-repository.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import {
  workspaceMemberTable,
  workspaceTable,
} from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const agentProfilesDatabasePropsSchema = z.object({ url: z.url() });

/** A migrated database of its own on the test Postgres. After each reset it holds Ada and Grace as members of the founding workspace, a second workspace neither is in, and no agent profiles or Claude tokens. */
export class AgentProfilesDatabase {
  readonly database: PostgresDatabase;
  readonly profiles: DrizzleAgentProfileRepository;
  readonly assignments: DrizzleAgentProfileBenchRepository;
  readonly principals: DrizzleServicePrincipalRepository;
  readonly tokens: DrizzleClaudeTokenRepository;
  readonly loans: DrizzleClaudeTokenLoanRepository;

  private constructor(props: z.input<typeof agentProfilesDatabasePropsSchema>) {
    this.database = new PostgresDatabase({
      url: agentProfilesDatabasePropsSchema.parse(props).url,
      queryTimeoutMilliseconds: 0,
    });
    this.profiles = new DrizzleAgentProfileRepository({
      database: this.database,
    });
    this.assignments = new DrizzleAgentProfileBenchRepository({
      database: this.database,
    });
    this.principals = new DrizzleServicePrincipalRepository({
      database: this.database,
    });
    this.tokens = new DrizzleClaudeTokenRepository({ database: this.database });
    this.loans = new DrizzleClaudeTokenLoanRepository({
      database: this.database,
    });
  }

  /** Deleting the people takes their profiles with them. Service accounts go first, since a person who owns one cannot be deleted. */
  async reset(): Promise<void> {
    await this.database.system.delete(serviceProfileTable);
    await this.database.system.delete(agentProfileTable);
    await this.database.system.delete(userTable);
    await SeededFoundingWorkspace.in(this.database);
    await this.database.system
      .insert(workspaceTable)
      .values({ id: otherAgentWorkspaceId, name: 'Another workspace' })
      .onConflictDoNothing();
    await this.database.system.insert(userTable).values([
      {
        id: agentProfilePeople.ada,
        name: 'Ada',
        email: 'ada@example.com',
      },
      {
        id: agentProfilePeople.grace,
        name: 'Grace',
        email: 'grace@example.com',
      },
    ]);
    await this.database.system.insert(workspaceMemberTable).values(
      Object.values(agentProfilePeople).map((userId) => ({
        workspaceId: foundingWorkspaceId,
        userId,
        role: 'member' as const,
      })),
    );
  }

  /** Takes the person out of the founding workspace, as leaving it does. */
  async leave(userId: string): Promise<void> {
    await this.database.system
      .delete(workspaceMemberTable)
      .where(
        and(
          eq(workspaceMemberTable.workspaceId, foundingWorkspaceId),
          eq(workspaceMemberTable.userId, userId),
        ),
      );
  }

  /** Makes the person a member of the second workspace too. */
  async joinOther(userId: string): Promise<void> {
    await this.database.system.insert(workspaceMemberTable).values({
      workspaceId: otherAgentWorkspaceId,
      userId,
      role: 'member',
    });
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  /** Creates `name` on the server at `serverUrl` when it is missing, and migrates it. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<AgentProfilesDatabase> {
    const server = new pg.Client({ connectionString: props.serverUrl });
    await server.connect();
    try {
      const existing = await server.query(
        'select 1 from pg_database where datname = $1',
        [props.name],
      );
      if (existing.rowCount === 0) {
        await server.query(`create database "${props.name}"`);
      }
    } finally {
      await server.end();
    }

    const url = new URL(props.serverUrl);
    url.pathname = `/${props.name}`;
    const opened = new AgentProfilesDatabase({ url: url.toString() });
    await opened.database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return opened;
  }
}
