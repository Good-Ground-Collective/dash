import { SeededFoundingWorkspace } from '#src/workspaces/__tests__/support/seeded-founding-workspace.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import pg from 'pg';
import { z } from 'zod';

import { agentSessionTable } from '#src/agents/repositories/agent-sessions/agent-sessions-table.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { questionIds } from '#src/questions/__tests__/support/agent-question-fixtures.ts';
import { DrizzleAgentQuestionTickets } from '#src/questions/repositories/agent-question-tickets/agent-question-tickets.ts';
import { DrizzleAgentQuestionLinkRepository } from '#src/questions/repositories/agent-question-links/agent-question-link-repository.ts';
import { DrizzleAgentQuestionRepository } from '#src/questions/repositories/agent-questions/drizzle-agent-question-repository.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

const agentQuestionsDatabasePropsSchema = z.object({ url: z.url() });

/**
 * A migrated database of its own on the test Postgres, so test files running side by side never
 * reset each other's rows. After each reset it holds Ada, Grace and Ada's two benches, and no
 * questions.
 */
export class AgentQuestionsDatabase {
  readonly database: PostgresDatabase;
  readonly questions: DrizzleAgentQuestionRepository;
  readonly links: DrizzleAgentQuestionLinkRepository;
  readonly tickets: DrizzleAgentQuestionTickets;

  private constructor(
    props: z.input<typeof agentQuestionsDatabasePropsSchema>,
  ) {
    const parsed = agentQuestionsDatabasePropsSchema.parse(props);
    this.database = new PostgresDatabase({
      url: parsed.url,
      queryTimeoutMilliseconds: 0,
    });
    this.questions = new DrizzleAgentQuestionRepository({
      database: this.database,
    });
    this.links = new DrizzleAgentQuestionLinkRepository({
      database: this.database,
    });
    this.tickets = new DrizzleAgentQuestionTickets({
      database: this.database,
    });
  }

  async reset(): Promise<void> {
    const orm = this.database.orm;
    await orm.delete(agentQuestionTable);
    await orm.delete(needsYouItemTable);
    await orm.delete(agentSessionTable);
    await orm.delete(serviceProfileTable);
    await orm.delete(userTable);
    await orm.insert(userTable).values([
      { id: questionIds.ada, name: 'Ada', email: 'ada@example.com' },
      { id: questionIds.grace, name: 'Grace', email: 'grace@example.com' },
      {
        id: questionIds.studioMac,
        name: 'Studio Mac',
        email: 'studio-mac@example.com',
      },
      {
        id: questionIds.otherMac,
        name: 'Other Mac',
        email: 'other-mac@example.com',
      },
    ]);
    await SeededFoundingWorkspace.in(this.database);
    await orm.insert(serviceProfileTable).values([
      {
        principalId: questionIds.studioMac,
        ownerUserId: questionIds.ada,
        workspaceId: foundingWorkspaceId,
        benchId: 'studio-mac',
        description: 'The desk machine',
      },
      {
        principalId: questionIds.otherMac,
        ownerUserId: questionIds.ada,
        workspaceId: foundingWorkspaceId,
        benchId: 'other-mac',
        description: 'Another desk',
      },
    ]);
  }

  /** Stores a Needs you item for the studio Mac's session and answers its id. */
  async needsYouItemId(): Promise<string> {
    const [item] = await this.database.orm
      .insert(needsYouItemTable)
      .values({
        workspaceId: foundingWorkspaceId,
        reportedBy: questionIds.studioMac,
        sessionId: 'session-cache',
      })
      .returning({ id: needsYouItemTable.id });
    if (item === undefined) {
      throw new TypeError('The Needs you item was not stored');
    }
    return item.id;
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  /** The test database once the suite has opened it. */
  static required(
    store: AgentQuestionsDatabase | undefined,
  ): AgentQuestionsDatabase {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run repository tests');
    }
    return store;
  }

  /** Creates `name` on the server at `serverUrl` when it is missing, and migrates it. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<AgentQuestionsDatabase> {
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
    const opened = new AgentQuestionsDatabase({ url: url.toString() });
    await opened.database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return opened;
  }
}
