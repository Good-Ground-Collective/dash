import { eq } from 'drizzle-orm';

import { claudeTokenTable } from '#src/agent-profiles/repositories/claude-tokens/claude-tokens-table.ts';
import { RevocationBench } from '#src/tasks/__tests__/support/revocation/revocation-bench.ts';
import type { RevocationWorld } from '#src/tasks/__tests__/support/revocation/revocation-world.ts';
import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import type { Task } from '#src/tasks/contracts/task.ts';

/** Marked runs of an agent whose bench then reports a failure. */
export class RefusedTokenRuns {
  /** A run on the first token the agent was lent, marked by disconnecting its App, with a second one lent since. */
  static async disconnected(
    world: RevocationWorld,
    props: { agentId: string; kind: 'research' | 'chat' },
  ): Promise<{ task: Task; taken: string; other: string }> {
    const { agentId, kind } = props;
    const taken = await world.store.claudeTokens.lend({ agentId });
    await world.triggers.connectApp(agentId);
    const task = await world.claimed({ agentId, kind });
    const other = await world.store.claudeTokens.lend({ agentId });
    await world.triggers.agents.disconnectGithubApp({
      workspaceId: task.workspaceId,
      id: agentId,
    });
    return { task, taken, other };
  }

  static async report(
    world: RevocationWorld,
    task: Task,
    code: string,
  ): Promise<void> {
    await new RevocationBench({ world }).finish(
      { ...task, benchId: taskIds.deskBench },
      { outcome: 'failed', failure: { code, message: 'Refused.' } },
    );
  }

  static async brokenAt(
    world: RevocationWorld,
    claudeTokenId: string,
  ): Promise<Date | null | undefined> {
    const [token] = await world.store.database.system
      .select({ brokenAt: claudeTokenTable.brokenAt })
      .from(claudeTokenTable)
      .where(eq(claudeTokenTable.id, claudeTokenId));
    return token?.brokenAt;
  }
}
