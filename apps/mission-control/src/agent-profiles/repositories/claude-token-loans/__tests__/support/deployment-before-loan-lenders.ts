import { inject } from 'vitest';
import { z } from 'zod';

import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';

const databaseUrl = inject('databaseUrl');

export const ada = 'f0000000-0000-4000-8000-0000000000a1';
export const grace = 'f0000000-0000-4000-8000-0000000000a2';
const workspace = 'f0000000-0000-4000-8000-00000000000a';

export const agents = {
  scout: 'f1000000-0000-4000-8000-000000000001',
  weaver: 'f1000000-0000-4000-8000-000000000002',
} as const;

export const tokens = {
  adas: 'f2000000-0000-4000-8000-000000000001',
  adasSpare: 'f2000000-0000-4000-8000-000000000002',
  graces: 'f2000000-0000-4000-8000-000000000003',
} as const;

const deploymentPropsSchema = z.object({
  database: z.custom<PostgresDatabase>(),
});

/** A database migrated to the step before a loan named its lender, holding Ada, a member of the agents' workspace, Grace, who is not, their tokens and two agents. */
export class DeploymentBeforeLoanLenders {
  readonly database: PostgresDatabase;

  private constructor(props: z.input<typeof deploymentPropsSchema>) {
    this.database = deploymentPropsSchema.parse(props).database;
  }

  async rows(query: string): Promise<unknown[]> {
    const result = await this.database.system.execute(query);
    return result.rows;
  }

  async lend(props: {
    claudeTokenId: string;
    agentProfileId: string;
    pinned: boolean;
  }): Promise<void> {
    await this.rows(
      `insert into claude_token_loan (claude_token_id, agent_profile_id, pinned) values ('${props.claudeTokenId}', '${props.agentProfileId}', ${String(props.pinned)})`,
    );
  }

  /** Ada lends one agent two tokens, the first pinned, and Grace pins hers on the other. */
  async storeLoans(): Promise<void> {
    for (const [claudeTokenId, agentProfileId, pinned] of [
      [tokens.adas, agents.scout, true],
      [tokens.adasSpare, agents.scout, false],
      [tokens.graces, agents.weaver, true],
    ] as const) {
      await this.lend({ claudeTokenId, agentProfileId, pinned });
    }
  }

  async upgrade(): Promise<void> {
    await this.database.migrate({ migrationsFolder: MigrationsFolder.path() });
  }

  /** Every loan, in the order of its token and agent. */
  loans(): Promise<unknown[]> {
    return this.rows(
      `select claude_token_id as "claudeTokenId", agent_profile_id as "agentProfileId", lender_user_id as "lenderUserId", pinned from claude_token_loan order by claude_token_id, agent_profile_id`,
    );
  }

  static async create(name: string): Promise<DeploymentBeforeLoanLenders> {
    const database = await DatabaseBeforeMigration.create({
      serverUrl: databaseUrl ?? '',
      name,
      migration: 'claude_token_loan_lender',
    });
    const deployment = new DeploymentBeforeLoanLenders({ database });

    for (const statement of [
      `insert into "user" (id, name, email, kind) values ('${ada}', 'Ada', 'ada@example.com', 'user'), ('${grace}', 'Grace', 'grace@example.com', 'user')`,
      `insert into workspace (id, name) values ('${workspace}', 'Team')`,
      `insert into workspace_member (workspace_id, user_id, role) values ('${workspace}', '${ada}', 'owner')`,
      `insert into agent_profile (id, owner_user_id, workspace_id, name) values ('${agents.scout}', '${ada}', '${workspace}', 'Scout'), ('${agents.weaver}', '${ada}', '${workspace}', 'Weaver')`,
      `insert into claude_token (id, owner_user_id, label, sealed_token, last_four) values ('${tokens.adas}', '${ada}', 'Laptop', 'sealed', 'AAAA'), ('${tokens.adasSpare}', '${ada}', 'Desk', 'sealed', 'BBBB'), ('${tokens.graces}', '${grace}', 'Laptop', 'sealed', 'CCCC')`,
    ]) {
      await deployment.rows(statement);
    }
    return deployment;
  }
}
