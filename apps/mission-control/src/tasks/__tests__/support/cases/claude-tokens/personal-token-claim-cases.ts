import { randomUUID } from 'node:crypto';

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

const { ada, grace, deskBench, spareBench, otherWorkspace } = taskIds;

/** The Claude token a claim gives a task with no agent, starting from people who have none. */
export class PersonalTokenClaimCases {
  static define(world: () => TaskWorld): void {
    PersonalTokenClaimCases.recordsTheChoice(world);
    PersonalTokenClaimCases.ranksByHeadroom(world);
    PersonalTokenClaimCases.skipsUnusableTokens(world);
    PersonalTokenClaimCases.fallsBackToARejectedToken(world);
    PersonalTokenClaimCases.ignoresColleaguesAndLoans(world);
    PersonalTokenClaimCases.waitsForAToken(world);
    PersonalTokenClaimCases.ignoresAStarterWhoLeft(world);
    PersonalTokenClaimCases.keepsWorkspacesApart(world);
    PersonalTokenClaimCases.choosesAgainOnResume(world);
    PersonalTokenClaimCases.leavesBenchesWithoutPersonalWorkAlone(world);
  }

  private static claim(
    world: TaskWorld,
    task: Task,
    at: number,
  ): Promise<TaskClaimResult> {
    return world.tasks.claim({
      benchId: task.benchId ?? deskBench,
      taskId: task.id,
      now: TaskFixtures.after(at),
    });
  }

  /** A token of Ada's whose window a run read as `utilization` used. */
  private static async usedUpBy(
    world: TaskWorld,
    utilization: number,
  ): Promise<string> {
    const id = await world.claudeTokens.hold();
    await world.claudeTokens.tokens.recordReading({
      id,
      reading: {
        rateLimitStatus: 'allowed',
        fiveHourUtilization: utilization,
        fiveHourResetsAt: null,
        observedAt: TaskFixtures.after(1),
      },
    });
    return id;
  }

  private static async expectStillQueued(
    world: TaskWorld,
    task: Task,
  ): Promise<void> {
    await expect(
      world.tasks.find({
        workspaceId: task.workspaceId,
        taskId: task.id,
      }),
    ).resolves.toMatchObject({
      state: 'queued',
      claimId: null,
      claudeTokenId: null,
    });
  }

  private static recordsTheChoice(world: () => TaskWorld): void {
    it('writes the starter’s own token on a task with no agent, and when the token was used', async () => {
      const { claudeTokens } = world();
      const id = await claudeTokens.hold();
      const task = await TaskQueueing.queue(world());

      const result = await PersonalTokenClaimCases.claim(world(), task, 5);

      expect(result).toMatchObject({
        kind: 'claimed',
        task: { claudeTokenId: id },
      });
      await expect(claudeTokens.tokens.find({ id })).resolves.toMatchObject({
        lastUsedAt: TaskFixtures.after(5),
      });
    });
  }

  private static ranksByHeadroom(world: () => TaskWorld): void {
    it('picks the token with the most headroom, then the one used longest ago, whatever the task pins', async () => {
      const busy = await PersonalTokenClaimCases.usedUpBy(world(), 0.9);
      const first = await PersonalTokenClaimCases.usedUpBy(world(), 0.2);
      const second = await PersonalTokenClaimCases.usedUpBy(world(), 0.2);
      const chosen: (string | null)[] = [];

      for (const at of [5, 6, 7]) {
        const task = await TaskQueueing.queue(world(), {
          claudeTokenPinId: busy,
        });
        const result = await PersonalTokenClaimCases.claim(world(), task, at);
        if (result.kind !== 'claimed') {
          throw new TypeError(`The claim came to ${result.kind}`);
        }
        chosen.push(result.task.claudeTokenId);
        await world().tasks.finish({
          benchId: deskBench,
          taskId: task.id,
          claimId: TaskQueueing.claimIdOf(result.task),
          outcome: 'done',
          now: TaskFixtures.after(at),
        });
      }

      const [one, two, three] = chosen;
      expect(new Set([one, two])).toEqual(new Set([first, second]));
      expect(three).toBe(one);
    });
  }

  private static skipsUnusableTokens(world: () => TaskWorld): void {
    it('skips a broken token and one that no longer opens, though both have more headroom', async () => {
      const { claudeTokens } = world();
      const broken = await claudeTokens.hold();
      await claudeTokens.tokens.markBroken({
        id: broken,
        reason: 'Refused',
        at: TaskFixtures.after(1),
        claimedAt: TaskFixtures.after(1),
      });
      await claudeTokens.tokens.create({
        id: randomUUID(),
        ownerUserId: ada,
        label: 'Sealed under an old secret',
        sealedToken: 'no-longer-opens',
        lastFour: 'EEEE',
      });
      const usable = await PersonalTokenClaimCases.usedUpBy(world(), 0.8);
      const task = await TaskQueueing.queue(world());

      const result = await PersonalTokenClaimCases.claim(world(), task, 5);

      expect(result).toMatchObject({ task: { claudeTokenId: usable } });
    });
  }

  private static fallsBackToARejectedToken(world: () => TaskWorld): void {
    it('uses a rejected token only when the starter has no other', async () => {
      const { claudeTokens } = world();
      const rejected = await claudeTokens.hold();
      await claudeTokens.tokens.recordReading({
        id: rejected,
        reading: {
          rateLimitStatus: 'rejected',
          fiveHourResetsAt: TaskFixtures.after(60),
          observedAt: TaskFixtures.after(1),
        },
      });
      const task = await TaskQueueing.claimed(world(), {
        now: TaskFixtures.after(5),
      });
      expect(task).toMatchObject({ claudeTokenId: rejected });

      await world().tasks.finish({
        benchId: deskBench,
        taskId: task.id,
        claimId: TaskQueueing.claimIdOf(task),
        outcome: 'done',
        now: TaskFixtures.after(5),
      });
      const usable = await PersonalTokenClaimCases.usedUpBy(world(), 0.9);
      const next = await TaskQueueing.queue(world());

      await expect(
        PersonalTokenClaimCases.claim(world(), next, 6),
      ).resolves.toMatchObject({ task: { claudeTokenId: usable } });
    });
  }

  private static ignoresColleaguesAndLoans(world: () => TaskWorld): void {
    it('never spends a colleague’s token, lent or not', async () => {
      const { claudeTokens } = world();
      const agentId = await claudeTokens.addAgent();
      const lent = await claudeTokens.lend({
        agentId,
        ownerUserId: grace,
        pinned: true,
      });
      const held = await claudeTokens.hold({ ownerUserId: grace });
      const task = await TaskQueueing.queue(world(), {
        claudeTokenPinId: lent,
      });

      const result = await PersonalTokenClaimCases.claim(world(), task, 5);

      expect(result).toEqual({ kind: 'no_claude_token' });
      await PersonalTokenClaimCases.expectStillQueued(world(), task);
      for (const id of [lent, held]) {
        await expect(claudeTokens.tokens.find({ id })).resolves.toMatchObject({
          lastUsedAt: null,
        });
      }
    });
  }

  private static waitsForAToken(world: () => TaskWorld): void {
    it('leaves a task with no agent queued while its starter has no usable token', async () => {
      const task = await TaskQueueing.queue(world());

      const result = await PersonalTokenClaimCases.claim(world(), task, 5);

      expect(result).toEqual({ kind: 'no_claude_token' });
      await PersonalTokenClaimCases.expectStillQueued(world(), task);
      await expect(world().claudeTokens.waits.among([task])).resolves.toEqual(
        new Set([task.id]),
      );
    });
  }

  private static ignoresAStarterWhoLeft(world: () => TaskWorld): void {
    it('neither counts nor chooses the token of a starter who left the workspace', async () => {
      const { claudeTokens } = world();
      const id = await claudeTokens.hold();
      const task = await TaskQueueing.queue(world());

      await world().leaveWorkspace(ada);
      const result = await PersonalTokenClaimCases.claim(world(), task, 5);

      expect(result).toEqual({ kind: 'no_claude_token' });
      await PersonalTokenClaimCases.expectStillQueued(world(), task);
      await expect(claudeTokens.waits.among([task])).resolves.toEqual(
        new Set([task.id]),
      );
      await expect(claudeTokens.tokens.find({ id })).resolves.toMatchObject({
        lastUsedAt: null,
      });
    });
  }

  private static keepsWorkspacesApart(world: () => TaskWorld): void {
    it('answers for each task by whether its starter belongs to that task’s workspace', async () => {
      const { claudeTokens } = world();
      const id = await claudeTokens.hold();
      await world().moveBench({
        benchId: spareBench,
        workspaceId: otherWorkspace,
      });
      const there = await TaskQueueing.queue(world(), {
        workspaceId: otherWorkspace,
        benchId: spareBench,
      });
      const here = await TaskQueueing.queue(world());

      await expect(claudeTokens.waits.among([there, here])).resolves.toEqual(
        new Set([there.id]),
      );
      await expect(
        PersonalTokenClaimCases.claim(world(), there, 5),
      ).resolves.toEqual({ kind: 'no_claude_token' });
      await expect(
        PersonalTokenClaimCases.claim(world(), here, 6),
      ).resolves.toMatchObject({ task: { claudeTokenId: id } });
    });
  }

  private static choosesAgainOnResume(world: () => TaskWorld): void {
    it('chooses again when a resumed chat with no agent is claimed again', async () => {
      const { claudeTokens, tasks, chatTasks } = world();
      await claudeTokens.hold();
      await claudeTokens.hold();
      const task = await TaskQueueing.queue(world(), { kind: 'chat' });
      const first = await PersonalTokenClaimCases.claim(world(), task, 1);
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
      const second = await PersonalTokenClaimCases.claim(world(), task, 4);

      expect(second).toMatchObject({ kind: 'claimed' });
      if (second.kind !== 'claimed') {
        return;
      }
      expect(second.task.claudeTokenId).not.toBeNull();
      expect(second.task.claudeTokenId).not.toBe(first.task.claudeTokenId);
    });
  }

  private static leavesBenchesWithoutPersonalWorkAlone(
    world: () => TaskWorld,
  ): void {
    it('neither offers nor hands a task with no agent to a bench that does not run personal work', async () => {
      const { claudeTokens, tasks } = world();
      const id = await claudeTokens.hold();
      const agentId = await claudeTokens.addAgent();
      await claudeTokens.lend({ agentId });
      const personal = await TaskQueueing.queue(world());
      const agents = await TaskQueueing.queue(world(), { agentId });

      const offers = await tasks.offers(deskBench, 10, { personal: false });
      const refused = await tasks.claim({
        benchId: deskBench,
        taskId: personal.id,
        now: TaskFixtures.after(5),
        personal: false,
      });

      expect(offers.map((task) => task.id)).toEqual([agents.id]);
      expect(refused).toEqual({ kind: 'unavailable' });
      await PersonalTokenClaimCases.expectStillQueued(world(), personal);
      await expect(claudeTokens.tokens.find({ id })).resolves.toMatchObject({
        lastUsedAt: null,
      });
    });
  }
}
