import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { workspacePeople } from '#src/workspaces/__tests__/support/workspace-people.ts';
import { DrizzleWorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

/** A migrated database of its own on the test Postgres. After each reset it holds Ada and Grace, and no workspaces. */
export class WorkspacesDatabase {
  readonly database: PostgresDatabase;
  readonly workspaces: DrizzleWorkspaceRepository;

  private constructor(props: { database: PostgresDatabase }) {
    this.database = props.database;
    this.workspaces = new DrizzleWorkspaceRepository(props);
  }

  async reset(): Promise<void> {
    await this.database.system.delete(workspaceTable);
    await this.database.system.delete(userTable);
    await this.database.system.insert(userTable).values([
      { id: workspacePeople.ada, name: 'Ada', email: 'ada@example.com' },
      { id: workspacePeople.grace, name: 'Grace', email: 'grace@example.com' },
    ]);
  }

  async close(): Promise<void> {
    await this.database.close();
  }

  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<WorkspacesDatabase> {
    return new WorkspacesDatabase({
      database: await MigratedTestDatabase.open(props),
    });
  }
}
