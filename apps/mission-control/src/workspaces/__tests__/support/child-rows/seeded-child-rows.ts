import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import { agentGithubAppTable } from '#src/agent-profiles/repositories/agent-github-apps/agent-github-apps-table.ts';
import { artifactRenderTable } from '#src/artifacts/repositories/artifact-renders/artifact-renders-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { benchStateTable } from '#src/benches/repositories/bench-states/bench-states-table.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { researchThreadTable } from '#src/tasks/repositories/research-threads/research-threads-table.ts';
import { taskChatMessageTable } from '#src/tasks/repositories/task-chat-messages/task-chat-messages-table.ts';
import { taskTable } from '#src/tasks/repositories/tasks/tasks-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const otherWorkspaceId = '30000000-0000-4000-8000-000000000001';
const at = new Date('2026-11-26T12:00:00Z');

/** The parents that one set of child rows hangs from, all of one workspace. */
export interface ChildRowParents {
  readonly bench: string;
  readonly agentProfile: string;
  readonly task: string;
  readonly version: string;
}

/**
 * The founding workspace and another one, each with a bench, an agent profile, a task and an
 * artifact version that has a child row of its own. The other workspace also has spare parents
 * with no child row, so that a row planted under one collides with no existing row.
 */
export class SeededChildRows {
  static readonly OWN = SeededChildRows.parents('1');

  static readonly OTHER = SeededChildRows.parents('2');

  static readonly SPARE = SeededChildRows.parents('3');

  static benchState(serviceProfileId: string) {
    return { serviceProfileId, lastReportedAt: at };
  }

  static githubApp(agentProfileId: string) {
    return {
      agentProfileId,
      appId: '1',
      slug: 'app',
      installationId: '2',
      sealedPrivateKey: 'sealed',
      botLogin: 'app[bot]',
      checkedAt: at,
      updatedAt: at,
    };
  }

  static chatMessage(taskId: string) {
    return { taskId, seq: 1, text: 'hello' };
  }

  static render(versionId: string) {
    return { versionId, variantKey: 'main', width: 'wide' as const };
  }

  static async seed(database: PostgresDatabase): Promise<void> {
    await SeededChildRows.clear(database);
    await database.system
      .insert(workspaceTable)
      .values([
        { id: foundingWorkspaceId, name: 'Good Ground Collective' },
        { id: otherWorkspaceId, name: 'Another team' },
      ])
      .onConflictDoNothing();

    const { OWN: own, OTHER: other, SPARE: spare } = SeededChildRows;
    await SeededChildRows.addParents(database, own, foundingWorkspaceId);
    await SeededChildRows.addParents(database, other, otherWorkspaceId);
    await SeededChildRows.addParents(database, spare, otherWorkspaceId);

    for (const parents of [own, other]) {
      await SeededChildRows.addChildren(database, parents);
    }
  }

  private static parents(set: string): ChildRowParents {
    return {
      bench: `40000000-0000-4000-8000-00000000000${set}`,
      agentProfile: `50000000-0000-4000-8000-00000000000${set}`,
      task: `60000000-0000-4000-8000-00000000000${set}`,
      version: `70000000-0000-4000-8000-00000000000${set}`,
    };
  }

  private static async clear(database: PostgresDatabase): Promise<void> {
    for (const table of [
      artifactTable,
      researchThreadTable,
      agentProfileTable,
      serviceProfileTable,
      userTable,
    ]) {
      await database.system.delete(table);
    }
  }

  /** The bench's service account also owns the other parents, to keep to one user a set. */
  private static async addParents(
    database: PostgresDatabase,
    parents: ChildRowParents,
    workspaceId: string,
  ): Promise<void> {
    const { bench, agentProfile, task, version } = parents;
    const system = database.system;
    await system
      .insert(userTable)
      .values({ id: bench, name: bench, email: `${bench}@example.com` });
    await system.insert(serviceProfileTable).values({
      principalId: bench,
      ownerUserId: bench,
      workspaceId,
      benchId: bench,
      description: 'A bench',
    });
    await system.insert(agentProfileTable).values({
      id: agentProfile,
      ownerUserId: bench,
      workspaceId,
      name: bench,
    });

    await system
      .insert(researchThreadTable)
      .values({ id: task, workspaceId, ownerUserId: bench, title: 'A thread' });
    await system.insert(taskTable).values({
      id: task,
      workspaceId,
      threadId: task,
      origin: 'new',
      ownerUserId: bench,
      benchName: 'bench',
      kind: 'research',
      question: 'Why?',
    });

    await system.insert(artifactTable).values({
      id: version,
      serviceProfileId: bench,
      workspaceId,
      sessionId: 'session',
      title: 'A page',
      kind: 'html',
      latestVersion: 1,
    });
    await system.insert(artifactVersionTable).values({
      id: version,
      artifactId: version,
      version: 1,
      title: 'A page',
      kind: 'html',
      widths: ['wide'],
      variants: [],
    });
  }

  private static async addChildren(
    database: PostgresDatabase,
    parents: ChildRowParents,
  ): Promise<void> {
    const system = database.system;
    await system
      .insert(benchStateTable)
      .values(SeededChildRows.benchState(parents.bench));
    await system
      .insert(agentGithubAppTable)
      .values(SeededChildRows.githubApp(parents.agentProfile));
    await system
      .insert(taskChatMessageTable)
      .values(SeededChildRows.chatMessage(parents.task));
    await system
      .insert(artifactRenderTable)
      .values(SeededChildRows.render(parents.version));
  }
}
