import { inArray, sql } from 'drizzle-orm';
import pg from 'pg';
import { z } from 'zod';

import { AgentHeartbeatFixtures } from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import type { AgentUsageSample } from '#src/agents/contracts/agent-session-usage.ts';
import type { AgentHeartbeatRecord } from '#src/agents/contracts/agent-heartbeat.ts';
import { DrizzleAgentHeartbeatRepository } from '#src/agents/repositories/agent-heartbeats/agent-heartbeat-repository.ts';
import { agentHeartbeatTable } from '#src/agents/repositories/agent-heartbeats/agent-heartbeats-table.ts';
import { DrizzleAgentSessionRepository } from '#src/agents/repositories/agent-sessions/agent-session-repository.ts';
import { DrizzleNeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';
import { needsYouItemTable } from '#src/agents/repositories/needs-you-items/needs-you-items-table.ts';
import { agentSessionUsageTable } from '#src/agents/repositories/agent-session-usage/agent-session-usage-table.ts';
import { DrizzleAgentSessionUsageRepository } from '#src/agents/repositories/agent-session-usage/agent-session-usage-repository.ts';
import { agentSessionTable } from '#src/agents/repositories/agent-sessions/agent-sessions-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { SeededFoundingWorkspace } from '#src/workspaces/__tests__/support/seeded-founding-workspace.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const agentRecordsDatabasePropsSchema = z.object({ url: z.url() });

/** The principals that report in these tests: the bench, and a second key that must never see or move the bench's sessions. */
export const reporterIds = {
  bench: '00000000-0000-4000-8000-0000000000b1',
  other: '00000000-0000-4000-8000-0000000000b2',
} as const;

/** A session of the bench in the founding workspace, as an item names it. */
export const benchSession = {
  reportedBy: reporterIds.bench,
  sessionId: 'session-1',
  workspaceId: foundingWorkspaceId,
};

/** A second workspace, whose members must never see the founding workspace's sessions. */
export const otherWorkspaceId = '00000000-0000-4000-8000-00000000000b';

/**
 * A migrated database of its own on the test Postgres, so test files running side by side
 * never reset each other's rows. It holds two workspaces, the principals that report, and no heartbeats or
 * session state, after each reset.
 */
export class AgentRecordsDatabase {
  readonly database: PostgresDatabase;
  readonly heartbeats: DrizzleAgentHeartbeatRepository;
  readonly sessions: DrizzleAgentSessionRepository;
  readonly usage: DrizzleAgentSessionUsageRepository;
  readonly needsYou: DrizzleNeedsYouItemRepository;

  private constructor(props: z.input<typeof agentRecordsDatabasePropsSchema>) {
    const parsed = agentRecordsDatabasePropsSchema.parse(props);
    this.database = new PostgresDatabase({
      url: parsed.url,
      queryTimeoutMilliseconds: 0,
    });
    this.heartbeats = new DrizzleAgentHeartbeatRepository({
      database: this.database,
    });
    this.sessions = new DrizzleAgentSessionRepository({
      database: this.database,
    });
    this.usage = new DrizzleAgentSessionUsageRepository({
      database: this.database,
    });
    this.needsYou = new DrizzleNeedsYouItemRepository({
      database: this.database,
    });
  }

  async reset(): Promise<void> {
    const system = this.database.system;
    await system.delete(agentHeartbeatTable);
    await system.delete(agentSessionTable);
    await system.delete(agentSessionUsageTable);
    await system.delete(needsYouItemTable);
    await system
      .delete(userTable)
      .where(inArray(userTable.id, Object.values(reporterIds)));
    await SeededFoundingWorkspace.in(this.database);
    await system
      .insert(workspaceTable)
      .values({ id: otherWorkspaceId, name: 'Another workspace' })
      .onConflictDoNothing();
    await system.insert(userTable).values([
      {
        id: reporterIds.bench,
        name: 'Studio Mac',
        email: 'studio-mac@example.com',
      },
      {
        id: reporterIds.other,
        name: 'Other bench',
        email: 'other-bench@example.com',
      },
    ]);
  }

  /** Sets when Mission Control last heard from `sessionId`, on every row it has. */
  async heardAt(props: { sessionId: string; at: Date }): Promise<void> {
    await this.database.system.execute(
      sql`update agent_session set updated_at = ${props.at} where session_id = ${props.sessionId}`,
    );
  }

  /** Opens `items` in order and gives each an `opened_at` `apartSeconds` after the one before, starting a second after the epoch, so the order a test expects never depends on the clock. */
  async openInOrder(
    items: Parameters<DrizzleNeedsYouItemRepository['open']>[0][],
    apartSeconds = 1,
  ): Promise<void> {
    for (const [index, item] of items.entries()) {
      const opened = await this.needsYou.open(item);
      if (opened === null) {
        throw new TypeError(
          `No item opened for ${item.agentId ?? 'the session'}`,
        );
      }
      await this.database.system.execute(
        sql`update needs_you_item set opened_at = to_timestamp(${1 + apartSeconds * (index + 1)}) where id = ${opened.id}`,
      );
    }
  }

  /** Sets when usage for `sessionId` last changed, on every row it has, or only on its `measure` rows when given. */
  async usageChangedAt(props: {
    sessionId: string;
    at: Date;
    measure?: string;
  }): Promise<void> {
    const measure =
      props.measure === undefined
        ? sql``
        : sql` and measure = ${props.measure}`;
    await this.database.system.execute(
      sql`update agent_session_usage set updated_at = ${props.at} where session_id = ${props.sessionId}${measure}`,
    );
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  /** A heartbeat from the bench, as `seth-laptop`, with `payload` laid over the fixture's and `reporter` laid over the bench's. */
  static record(
    payload: Parameters<typeof AgentHeartbeatFixtures.message>[0],
    reporter: Partial<Omit<AgentHeartbeatRecord, 'message'>> = {},
  ): AgentHeartbeatRecord {
    return {
      reporterName: 'seth-laptop',
      benchId: 'studio-mac',
      reportedBy: reporterIds.bench,
      workspaceId: foundingWorkspaceId,
      hue: 'blue',
      ...reporter,
      message: AgentHeartbeatFixtures.message(payload),
    };
  }

  /** A usage sample for `session-a`: 100 input tokens of Claude Opus over the first ten seconds, with `overrides` laid over it. */
  static usageSample(
    overrides: Partial<AgentUsageSample> = {},
  ): AgentUsageSample {
    return {
      sessionId: 'session-a',
      measure: 'input_tokens',
      model: 'claude-opus-4-5',
      series: 'series-1',
      startTimeUnixNano: 1_764_500_000_000_000_000n,
      timeUnixNano: 1_764_500_010_000_000_000n,
      value: 100,
      ...overrides,
    };
  }

  /** The test database once the suite has opened it. */
  static required(
    store: AgentRecordsDatabase | undefined,
  ): AgentRecordsDatabase {
    if (store === undefined) {
      throw new TypeError('Set DASH_TEST_DATABASE_URL to run repository tests');
    }
    return store;
  }

  /** Creates `name` on the server at `serverUrl` when it is missing, and migrates it. */
  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<AgentRecordsDatabase> {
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
    const opened = new AgentRecordsDatabase({ url: url.toString() });
    await opened.database.migrate({
      migrationsFolder: MigrationsFolder.path(),
    });
    return opened;
  }
}
