import { asc, eq } from 'drizzle-orm';

import { agentGithubAppTable } from '#src/agent-profiles/repositories/agent-github-apps/agent-github-apps-table.ts';
import { artifactRenderTable } from '#src/artifacts/repositories/artifact-renders/artifact-renders-table.ts';
import { benchStateTable } from '#src/benches/repositories/bench-states/bench-states-table.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import {
  type ChildRowParents,
  SeededChildRows,
} from '#src/workspaces/__tests__/support/child-rows/seeded-child-rows.ts';
import { taskChatMessageTable } from '#src/tasks/repositories/task-chat-messages/task-chat-messages-table.ts';

/** One child table, read and written by the parent its rows hang from. */
export interface ChildRowTable {
  readonly name: string;
  readonly parent: keyof ChildRowParents;
  /** The parent of every row the executor sees. */
  seen(executor: DatabaseExecutor): Promise<string[]>;
  /** Changes the rows under `parentId` and returns those it changed. */
  rewrite(executor: DatabaseExecutor, parentId: string): Promise<object[]>;
  add(executor: DatabaseExecutor, parentId: string): Promise<object>;
  /** Moves every row the executor can change under `parentId`. */
  move(executor: DatabaseExecutor, parentId: string): Promise<object>;
}

/** One table for each kind of parent. */
export const childRowTables: readonly ChildRowTable[] = [
  {
    name: 'bench_state',
    parent: 'bench',
    async seen(executor) {
      const rows = await executor
        .select({ parent: benchStateTable.serviceProfileId })
        .from(benchStateTable)
        .orderBy(asc(benchStateTable.serviceProfileId));
      return rows.map((row) => row.parent);
    },
    rewrite: (executor, parentId) =>
      executor
        .update(benchStateTable)
        .set({ lastReportedAt: new Date() })
        .where(eq(benchStateTable.serviceProfileId, parentId))
        .returning(),
    add: (executor, parentId) =>
      executor
        .insert(benchStateTable)
        .values(SeededChildRows.benchState(parentId)),
    move: (executor, parentId) =>
      executor.update(benchStateTable).set({ serviceProfileId: parentId }),
  },
  {
    name: 'agent_github_app',
    parent: 'agentProfile',
    async seen(executor) {
      const rows = await executor
        .select({ parent: agentGithubAppTable.agentProfileId })
        .from(agentGithubAppTable)
        .orderBy(asc(agentGithubAppTable.agentProfileId));
      return rows.map((row) => row.parent);
    },
    rewrite: (executor, parentId) =>
      executor
        .update(agentGithubAppTable)
        .set({ slug: 'rewritten' })
        .where(eq(agentGithubAppTable.agentProfileId, parentId))
        .returning(),
    add: (executor, parentId) =>
      executor
        .insert(agentGithubAppTable)
        .values(SeededChildRows.githubApp(parentId)),
    move: (executor, parentId) =>
      executor.update(agentGithubAppTable).set({ agentProfileId: parentId }),
  },
  {
    name: 'task_chat_message',
    parent: 'task',
    async seen(executor) {
      const rows = await executor
        .select({ parent: taskChatMessageTable.taskId })
        .from(taskChatMessageTable)
        .orderBy(asc(taskChatMessageTable.taskId));
      return rows.map((row) => row.parent);
    },
    rewrite: (executor, parentId) =>
      executor
        .update(taskChatMessageTable)
        .set({ text: 'rewritten' })
        .where(eq(taskChatMessageTable.taskId, parentId))
        .returning(),
    add: (executor, parentId) =>
      executor
        .insert(taskChatMessageTable)
        .values(SeededChildRows.chatMessage(parentId)),
    move: (executor, parentId) =>
      executor.update(taskChatMessageTable).set({ taskId: parentId }),
  },
  {
    name: 'artifact_render',
    parent: 'version',
    async seen(executor) {
      const rows = await executor
        .select({ parent: artifactRenderTable.versionId })
        .from(artifactRenderTable)
        .orderBy(asc(artifactRenderTable.versionId));
      return rows.map((row) => row.parent);
    },
    rewrite: (executor, parentId) =>
      executor
        .update(artifactRenderTable)
        .set({ attempts: 9 })
        .where(eq(artifactRenderTable.versionId, parentId))
        .returning(),
    add: (executor, parentId) =>
      executor
        .insert(artifactRenderTable)
        .values(SeededChildRows.render(parentId)),
    move: (executor, parentId) =>
      executor.update(artifactRenderTable).set({ versionId: parentId }),
  },
];
