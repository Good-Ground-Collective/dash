import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MissionSweepCases } from '#src/tasks/__tests__/support/cases/mission-run-control/mission-sweep-cases.ts';
import { TaskServicesWorld } from '#src/tasks/__tests__/support/services/task-services-world.ts';
import {
  TaskFixtures,
  taskIds,
} from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import { taskLimits } from '#src/tasks/definitions/task-limits/task-limits.ts';
import { TaskNotClaimableError } from '#src/tasks/errors.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let services: TaskServicesWorld;
beforeEach(async () => {
  services = new TaskServicesWorld();
  await services.allowPersonalWork();
  services.startClock();
});
afterEach(() => {
  vi.useRealTimers();
});

const lapse = taskLimits.leaseTtlMs + 1000;

describe('EndingTaskSweep lapsed leases', () => {
  it('fails a task whose lease lapsed as bench_lost, and never queues it again', async () => {
    const { task } = await services.claimed();
    services.clock.advance(lapse);

    const ended = await services.sweep.run({ now: services.clock.now() });

    expect(ended).toBe(1);
    expect(await services.stored(task.id)).toMatchObject({
      state: 'failed',
      failureReason: 'bench_lost',
      claimId: null,
    });
    await expect(
      services.benchQueue.claim({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
        taskId: task.id,
      }),
    ).rejects.toThrow(TaskNotClaimableError);
    expect(
      (
        await services.benchQueue.offers({
          workspaceId: foundingWorkspaceId,
          benchId: taskIds.deskBench,
        })
      ).offers,
    ).toEqual([]);
  });

  it('cancels a lapsed task its owner asked to stop', async () => {
    const { task } = await services.claimed();
    await services.queue.cancel({
      userId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
    });
    services.clock.advance(lapse);

    await services.sweep.run({ now: services.clock.now() });

    expect(await services.stored(task.id)).toMatchObject({
      state: 'cancelled',
    });
  });

  it('leaves a task whose bench keeps renewing alone', async () => {
    const { task, claimId } = await services.claimed();
    services.clock.advance(lapse - 2000);
    await services.benchQueue.renew({
      workspaceId: foundingWorkspaceId,
      benchId: taskIds.deskBench,
      taskId: task.id,
      claimId,
    });
    services.clock.advance(lapse - 2000);

    expect(await services.sweep.run({ now: services.clock.now() })).toBe(0);
    expect(await services.stored(task.id)).toMatchObject({ state: 'running' });
  });
});

MissionSweepCases.run(() => services);

describe('EndingTaskSweep time limit', () => {
  it('fails a task that ran past the time limit as time_limit', async () => {
    const { task, claimId } = await services.claimed();
    const steps = Math.ceil(
      (taskLimits.taskTimeLimitMs + taskLimits.leaseTtlMs) /
        taskLimits.leaseRenewMs,
    );
    for (let step = 0; step <= steps; step += 1) {
      services.clock.advance(taskLimits.leaseRenewMs);
      await services.benchQueue.renew({
        workspaceId: foundingWorkspaceId,
        benchId: taskIds.deskBench,
        taskId: task.id,
        claimId,
      });
    }

    await services.sweep.run({ now: services.clock.now() });

    expect(await services.stored(task.id)).toMatchObject({
      state: 'failed',
      failureReason: 'time_limit',
    });
  });
});

describe('EndingTaskSweep silence limit', () => {
  it('fails a chat silent past the silence limit as silence_limit, and leaves one waiting on the owner alone', async () => {
    const silent = await TaskQueueing.claimed(services.world, {
      now: TaskFixtures.after(0),
      kind: 'chat',
    });
    const waiting = await TaskQueueing.claimed(services.world, {
      now: TaskFixtures.after(0),
      kind: 'chat',
    });
    await services.world.tasks.applyUpdate({
      workspaceId: foundingWorkspaceId,
      taskId: waiting.id,
      claimId: TaskQueueing.claimIdOf(waiting),
      state: 'waiting_on_you',
      questionId: 'question-1',
      seq: 1,
      now: TaskFixtures.after(60),
    });
    const heardBefore = services.heard.changes.length;
    const silenceSeconds = taskLimits.chatSilenceLimitMs / 1000;
    for (const task of [silent, waiting]) {
      await services.world.tasks.renew({
        workspaceId: foundingWorkspaceId,
        taskId: task.id,
        claimId: TaskQueueing.claimIdOf(task),
        now: TaskFixtures.after(silenceSeconds),
      });
    }

    const ended = await services.sweep.run({
      now: TaskFixtures.after(silenceSeconds + 1),
    });

    expect(ended).toBe(1);
    expect(await services.stored(silent.id)).toMatchObject({
      state: 'failed',
      failureReason: 'silence_limit',
    });
    expect(await services.stored(waiting.id)).toMatchObject({
      state: 'waiting_on_you',
    });
    expect(services.heard.endings).toEqual([
      { taskId: silent.id, state: 'failed' },
    ]);
    expect(services.heard.changes.slice(heardBefore)).toEqual([
      { taskId: silent.id, state: 'failed', threadStatus: 'open' },
    ]);
  });
});

describe('EndingTaskSweep removed benches', () => {
  it('fails the queued and held tasks of a removed bench as bench_removed', async () => {
    const { task: held } = await services.claimed();
    const waiting = await services.asked({ question: 'Another' });
    await services.world.removeBench(taskIds.deskBench);

    const ended = await services.sweep.run({ now: services.clock.now() });

    expect(ended).toBe(2);
    expect(await services.stored(held.id)).toMatchObject({
      state: 'failed',
      failureReason: 'bench_removed',
    });
    expect(await services.stored(waiting.id)).toMatchObject({
      state: 'failed',
      failureReason: 'bench_removed',
    });
  });
});

describe('EndingTaskSweep announcements', () => {
  it('tells the listeners once of each ending, and nothing on a second sweep', async () => {
    const { task } = await services.claimed();
    services.clock.advance(lapse);
    const heardBefore = services.heard.changes.length;

    await services.sweep.run({ now: services.clock.now() });
    await services.sweep.run({ now: services.clock.now() });

    expect(services.heard.changes.slice(heardBefore)).toEqual([
      { taskId: task.id, state: 'failed', threadStatus: 'open' },
    ]);
    expect(services.heard.endings).toEqual([
      { taskId: task.id, state: 'failed' },
    ]);
  });
});

describe('EndingTaskSweep benches without bench:tasks', () => {
  it('fails a queued task whose bench lost bench:tasks as bench_removed, once', async () => {
    const unpaired = new Set<string>();
    services = new TaskServicesWorld({ unpairedBenches: unpaired });
    services.startClock();
    const task = await services.asked();
    unpaired.add(taskIds.deskBench);
    const heardBefore = services.heard.changes.length;

    const ended = await services.sweep.run({ now: services.clock.now() });
    const again = await services.sweep.run({ now: services.clock.now() });

    expect(ended).toBe(1);
    expect(again).toBe(0);
    expect(await services.stored(task.id)).toMatchObject({
      state: 'failed',
      failureReason: 'bench_removed',
    });
    expect(services.heard.changes.slice(heardBefore)).toHaveLength(1);
    expect(services.heard.endings).toEqual([
      { taskId: task.id, state: 'failed' },
    ]);
  });

  it('leaves a queued task on a bench that still holds bench:tasks, and a held task, alone', async () => {
    const queued = await services.asked();
    const { task: held } = await services.claimed({ question: 'Another' });

    expect(await services.sweep.run({ now: services.clock.now() })).toBe(0);
    expect(await services.stored(queued.id)).toMatchObject({ state: 'queued' });
    expect(await services.stored(held.id)).toMatchObject({ state: 'running' });
    expect(services.heard.endings).toEqual([]);
  });

  it('looks a bench account up once per run, however many tasks wait on it', async () => {
    await services.asked({ question: 'First' });
    await services.asked({ question: 'Second' });
    await services.asked({ question: 'Third' });
    services.principals.lookups.length = 0;

    expect(await services.sweep.run({ now: services.clock.now() })).toBe(0);

    expect(services.principals.lookups).toEqual([taskIds.deskBench]);
  });
});

describe('EndingTaskSweep resumable chats', () => {
  async function resumable() {
    const { task, claimId } = await services.chatClaimed();
    await services.benchQueue.update({
      workspaceId: foundingWorkspaceId,
      benchId: taskIds.deskBench,
      taskId: task.id,
      claimId,
      state: 'resumable',
      sessionId: 'session-1',
    });
    return task;
  }

  it('closes a chat resumable for seven days as done, and tells the listeners it ended', async () => {
    const chat = await resumable();
    services.clock.advance(taskLimits.chatResumableMs + 1000);

    const ended = await services.sweep.run({ now: services.clock.now() });

    expect(ended).toBe(1);
    expect(await services.stored(chat.id)).toMatchObject({ state: 'done' });
    expect(services.heard.endings).toContainEqual({
      taskId: chat.id,
      state: 'done',
    });
  });

  it('leaves a chat alone that has been resumable for less, or that a message queued again', async () => {
    const quiet = await resumable();
    services.clock.advance(taskLimits.chatResumableMs - 60_000);
    const woken = await resumable();
    await services.chats.send({
      userId: taskIds.ada,
      workspaceId: foundingWorkspaceId,
      taskId: woken.id,
      text: 'Still there?',
      imageIds: [],
      sendNow: false,
    });
    services.clock.advance(120_000);

    const ended = await services.sweep.run({ now: services.clock.now() });

    expect(ended).toBe(1);
    expect(await services.stored(quiet.id)).toMatchObject({ state: 'done' });
    expect(await services.stored(woken.id)).toMatchObject({ state: 'queued' });
  });
});
