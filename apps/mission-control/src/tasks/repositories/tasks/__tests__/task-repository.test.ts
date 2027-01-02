import { beforeEach, expect, it } from 'vitest';

import { AgentTaskCases } from '#src/tasks/__tests__/support/agents/agent-task-cases.ts';
import { PersonalTaskCases } from '#src/tasks/__tests__/support/cases/claude-tokens/personal-task-cases.ts';
import { PersonalTokenClaimCases } from '#src/tasks/__tests__/support/cases/claude-tokens/personal-token-claim-cases.ts';
import { ClaudeTokenClaimCases } from '#src/tasks/__tests__/support/cases/claude-tokens/claude-token-claim-cases.ts';
import { DepartedLenderCases } from '#src/tasks/__tests__/support/cases/claude-tokens/departed-lender-cases.ts';
import { LenderClaimCases } from '#src/tasks/__tests__/support/cases/claude-tokens/lender-claim-cases.ts';
import { PinnedTokenClaimCases } from '#src/tasks/__tests__/support/cases/claude-tokens/pinned-token-claim-cases.ts';
import { WaitingTokenCases } from '#src/tasks/__tests__/support/cases/claude-tokens/waiting-token-cases.ts';
import { ClaimCases } from '#src/tasks/__tests__/support/cases/claim-cases.ts';
import { LeaseCases } from '#src/tasks/__tests__/support/cases/lease-cases.ts';
import { OwnershipCases } from '#src/tasks/__tests__/support/cases/ownership-cases.ts';
import { BenchLimitCases } from '#src/tasks/__tests__/support/cases/bench-limit-cases.ts';
import { RevokedRunCases } from '#src/tasks/__tests__/support/cases/revoked-runs/revoked-run-cases.ts';
import { RevokedRunSweepCases } from '#src/tasks/__tests__/support/cases/revoked-runs/revoked-run-sweep-cases.ts';
import { PreparationChatCases } from '#src/tasks/__tests__/support/cases/preparation-chats/preparation-chat-cases.ts';
import { PreparationColumnCases } from '#src/tasks/__tests__/support/cases/preparation-chats/preparation-column-cases.ts';
import { SweepCases } from '#src/tasks/__tests__/support/cases/sweep-cases.ts';
import { TaskCases } from '#src/tasks/__tests__/support/cases/task-cases.ts';
import { WorkspaceCases } from '#src/tasks/__tests__/support/cases/workspaces/workspace-cases.ts';
import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { TaskWorlds } from '#src/tasks/__tests__/support/task-worlds.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

TaskWorlds.behaves({
  databaseName: 'dash_test_personal_claims',
  cases: (world) => {
    PersonalTokenClaimCases.define(world);
    WaitingTokenCases.define(world);
  },
  databaseCases: (database) => PersonalTaskCases.define(database),
});

TaskWorlds.behaves({
  databaseName: 'dash_test_task_claims',
  cases: (world) => {
    beforeEach(() => world().claudeTokens.holdOwnTokens());
    ClaimCases.define(world);
    ClaudeTokenClaimCases.define(world);
    PinnedTokenClaimCases.define(world);
    LenderClaimCases.define(world);
    DepartedLenderCases.define(world);
    LeaseCases.define(world);
    SweepCases.define(world);
    RevokedRunCases.define(world);
    RevokedRunSweepCases.define(world);
    BenchLimitCases.define(world);
    TaskCases.define(world);
    PreparationChatCases.define(world);
    OwnershipCases.define(world);
    WorkspaceCases.define(world);
  },
  databaseCases: (database) => {
    AgentTaskCases.define(database);
    PreparationColumnCases.define(database);

    it('lets one of two concurrent claims for the same task win', async () => {
      const task = await TaskQueueing.queue(database());

      const results = await Promise.all(
        Array.from({ length: 4 }, () =>
          database().tasks.claim({
            workspaceId: foundingWorkspaceId,
            benchId: taskIds.deskBench,
            taskId: task.id,
            now: TaskFixtures.after(1),
          }),
        ),
      );

      const kinds = results.map((result) => result.kind).sort();
      expect(kinds).toEqual([
        'claimed',
        'unavailable',
        'unavailable',
        'unavailable',
      ]);
    });

    it('never lets concurrent claims push a bench past two held tasks', async () => {
      const queued = await Promise.all(
        Array.from({ length: 5 }, () => TaskQueueing.queue(database())),
      );

      const results = await Promise.all(
        queued.map((task) =>
          database().tasks.claim({
            workspaceId: foundingWorkspaceId,
            benchId: taskIds.deskBench,
            taskId: task.id,
            now: TaskFixtures.after(1),
          }),
        ),
      );

      expect(
        results.filter((result) => result.kind === 'claimed'),
      ).toHaveLength(2);
      expect(
        await database().tasks.held({
          workspaceId: foundingWorkspaceId,
          benchId: taskIds.deskBench,
        }),
      ).toHaveLength(2);
    });
  },
});
