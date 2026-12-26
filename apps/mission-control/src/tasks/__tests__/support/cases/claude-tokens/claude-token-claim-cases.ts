import { expect, it } from 'vitest';

import {
  taskIds,
  TaskFixtures,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TaskWorld } from '#src/tasks/__tests__/support/task-world.ts';
import type { Task } from '#src/tasks/contracts/task.ts';
import type { TaskClaimResult } from '#src/tasks/contracts/task-operations.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const { grace, deskBench, graceBench } = taskIds;

/** The Claude token a claim gives an agent task. */
export class ClaudeTokenClaimCases {
  static define(world: () => TaskWorld): void {
    ClaudeTokenClaimCases.recordsTheChoice(world);
    ClaudeTokenClaimCases.spendsOnlyTheStartersToken(world);
    ClaudeTokenClaimCases.waitsForAToken(world);
    ClaudeTokenClaimCases.waitsOutARejectedPin(world);
    ClaudeTokenClaimCases.boundsARejectionWithNoReset(world);
    ClaudeTokenClaimCases.leavesOtherTasksAlone(world);
    ClaudeTokenClaimCases.choosesAgainOnResume(world);
  }

  private static claim(
    world: TaskWorld,
    task: Task,
    at: number,
  ): Promise<TaskClaimResult> {
    return world.tasks.claim({
      benchId: deskBench,
      taskId: task.id,
      now: TaskFixtures.after(at),
    });
  }

  private static recordsTheChoice(world: () => TaskWorld): void {
    it('writes the chosen token on the task and when the token was used', async () => {
      const { claudeTokens } = world();
      const agentId = await claudeTokens.addAgent();
      await claudeTokens.lend({ agentId });
      const pinned = await claudeTokens.lend({ agentId, pinned: true });
      const task = await TaskQueueing.queue(world(), { agentId });

      const result = await ClaudeTokenClaimCases.claim(world(), task, 5);

      expect(result).toMatchObject({
        kind: 'claimed',
        task: { claudeTokenId: pinned },
      });
      await expect(
        claudeTokens.tokens.find({ id: pinned }),
      ).resolves.toMatchObject({ lastUsedAt: TaskFixtures.after(5) });
    });
  }

  private static spendsOnlyTheStartersToken(world: () => TaskWorld): void {
    it('leaves a colleague’s agent task queued rather than spend the lender’s token, pinned or not', async () => {
      const { claudeTokens } = world();
      const agentId = await claudeTokens.addAgent();
      const id = await claudeTokens.lend({ agentId, pinned: true });
      const colleagues = [{}, { claudeTokenPinId: id }];

      for (const pin of colleagues) {
        const task = await TaskQueueing.queue(world(), {
          ...pin,
          agentId,
          ownerUserId: grace,
          benchId: graceBench,
        });

        await expect(
          world().tasks.claim({
            benchId: graceBench,
            taskId: task.id,
            now: TaskFixtures.after(5),
          }),
        ).resolves.toEqual({ kind: 'no_claude_token' });
        await expect(
          world().tasks.find({
            workspaceId: foundingWorkspaceId,
            taskId: task.id,
          }),
        ).resolves.toMatchObject({ state: 'queued', claudeTokenId: null });
      }
      await expect(claudeTokens.tokens.find({ id })).resolves.toMatchObject({
        lastUsedAt: null,
      });

      const own = await TaskQueueing.queue(world(), { agentId });
      await expect(
        ClaudeTokenClaimCases.claim(world(), own, 6),
      ).resolves.toMatchObject({
        kind: 'claimed',
        task: { claudeTokenId: id },
      });
    });
  }

  private static waitsForAToken(world: () => TaskWorld): void {
    it('leaves an agent task queued while no lent token is usable', async () => {
      const { claudeTokens } = world();
      const agentId = await claudeTokens.addAgent();
      const id = await claudeTokens.lend({ agentId });
      await claudeTokens.tokens.markBroken({
        id,
        reason: 'Refused',
        at: TaskFixtures.after(1),
        claimedAt: TaskFixtures.after(1),
      });
      const task = await TaskQueueing.queue(world(), { agentId });

      const result = await ClaudeTokenClaimCases.claim(world(), task, 5);

      expect(result).toEqual({ kind: 'no_claude_token' });
      await expect(
        world().tasks.find({
          workspaceId: foundingWorkspaceId,
          taskId: task.id,
        }),
      ).resolves.toMatchObject({
        state: 'queued',
        claimId: null,
        claudeTokenId: null,
      });
      await expect(claudeTokens.tokens.find({ id })).resolves.toMatchObject({
        lastUsedAt: null,
      });
    });
  }

  private static waitsOutARejectedPin(world: () => TaskWorld): void {
    it('waits while the only lent token is pinned and rejected, then uses it once it resets', async () => {
      const { claudeTokens } = world();
      const agentId = await claudeTokens.addAgent();
      const pinned = await claudeTokens.lend({ agentId, pinned: true });
      await claudeTokens.tokens.recordReading({
        id: pinned,
        reading: {
          rateLimitStatus: 'rejected',
          fiveHourResetsAt: TaskFixtures.after(10),
          observedAt: TaskFixtures.after(1),
        },
      });
      const task = await TaskQueueing.queue(world(), { agentId });

      const early = await ClaudeTokenClaimCases.claim(world(), task, 5);
      const reset = await ClaudeTokenClaimCases.claim(world(), task, 11);

      expect(early).toEqual({ kind: 'no_claude_token' });
      expect(reset).toMatchObject({
        kind: 'claimed',
        task: { claudeTokenId: pinned },
      });
    });
  }

  private static boundsARejectionWithNoReset(world: () => TaskWorld): void {
    it('uses a pinned token again five hours after a rejection that named no reset', async () => {
      const { claudeTokens } = world();
      const agentId = await claudeTokens.addAgent();
      const pinned = await claudeTokens.lend({ agentId, pinned: true });
      await claudeTokens.tokens.recordReading({
        id: pinned,
        reading: {
          rateLimitStatus: 'rejected',
          fiveHourResetsAt: null,
          observedAt: TaskFixtures.after(1),
        },
      });
      const task = await TaskQueueing.queue(world(), { agentId });
      const fiveHours = 5 * 60 * 60;

      const early = await ClaudeTokenClaimCases.claim(world(), task, fiveHours);
      const lapsed = await ClaudeTokenClaimCases.claim(
        world(),
        task,
        fiveHours + 2,
      );

      expect(early).toEqual({ kind: 'no_claude_token' });
      expect(lapsed).toMatchObject({
        kind: 'claimed',
        task: { claudeTokenId: pinned },
      });
    });
  }

  private static leavesOtherTasksAlone(world: () => TaskWorld): void {
    it('claims a task with no agent without a token', async () => {
      const task = await TaskQueueing.queue(world());

      const result = await ClaudeTokenClaimCases.claim(world(), task, 5);

      expect(result).toMatchObject({
        kind: 'claimed',
        task: { claudeTokenId: null },
      });
    });
  }

  private static choosesAgainOnResume(world: () => TaskWorld): void {
    it('chooses again when a resumed chat is claimed again', async () => {
      const { claudeTokens, tasks, chatTasks } = world();
      const agentId = await claudeTokens.addAgent();
      await claudeTokens.lend({ agentId });
      await claudeTokens.lend({ agentId });
      const task = await TaskQueueing.queue(world(), {
        agentId,
        kind: 'chat',
      });
      const first = await ClaudeTokenClaimCases.claim(world(), task, 1);
      if (first.kind !== 'claimed' || first.task.claudeTokenId === null) {
        throw new TypeError(`The claim came to ${first.kind}`);
      }

      await claudeTokens.tokens.markBroken({
        id: first.task.claudeTokenId,
        reason: 'Refused',
        at: TaskFixtures.after(2),
        claimedAt: TaskFixtures.after(2),
      });
      await tasks.applyUpdate({
        taskId: task.id,
        claimId: TaskQueueing.claimIdOf(first.task),
        state: 'resumable',
        now: TaskFixtures.after(3),
      });
      await chatTasks.resume({
        workspaceId: foundingWorkspaceId,
        taskId: task.id,
      });
      const second = await ClaudeTokenClaimCases.claim(world(), task, 4);

      expect(second).toMatchObject({ kind: 'claimed' });
      if (second.kind !== 'claimed') {
        return;
      }
      expect(second.task.claudeTokenId).not.toBeNull();
      expect(second.task.claudeTokenId).not.toBe(first.task.claudeTokenId);
    });
  }
}
