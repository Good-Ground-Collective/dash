import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { HarnessPeople } from '#src/tasks/__tests__/support/people/harness-people.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';

const defaultLimits = {
  taskTimeLimitMinutes: 30,
  chatSilenceLimitMinutes: 60,
  chatIdleTimeoutMinutes: 15,
  maxSlots: 2,
};
const unreadyReason = "This bench's daemon does not run tasks yet";

let harness: TasksHarness;
let deskId: string;
beforeEach(async () => {
  harness = await TasksHarness.start();
  deskId = await harness.pairBench({ benchId: 'desk' });
});
afterEach(async () => {
  await harness.stop();
});

describe('/api/tasks/settings', () => {
  it('reads, sets and clears the default bench', async () => {
    const empty = await harness.request({
      method: 'GET',
      url: '/api/tasks/settings',
    });
    const set = await harness.request({
      method: 'PUT',
      url: '/api/tasks/settings',
      payload: { defaultBenchId: deskId },
    });
    const cleared = await harness.request({
      method: 'PUT',
      url: '/api/tasks/settings',
      payload: { defaultBenchId: null },
    });

    expect(empty.body).toMatchObject({ defaultBenchId: null });
    expect(set.body).toMatchObject({ defaultBenchId: deskId });
    expect(cleared.body).toMatchObject({ defaultBenchId: null });
  });

  it('answers 404 for a bench of another workspace', async () => {
    const theirBench = await HarnessPeople.pairOutsiderBench(
      harness,
      'eve-desk',
    );

    const refused = await harness.request({
      method: 'PUT',
      url: '/api/tasks/settings',
      payload: { defaultBenchId: theirBench },
    });

    expect(refused.statusCode).toBe(404);
  });
});

describe('/api/tasks/settings bench limits', () => {
  it('reads thirty, sixty and fifteen minutes for each of the workspace’s benches until someone chooses', async () => {
    const spareId = await harness.pairBench({ benchId: 'spare' });
    await HarnessPeople.pairOutsiderBench(harness, 'eve-desk');

    const answer = await harness.request({
      method: 'GET',
      url: '/api/tasks/settings',
    });

    expect(answer.body).toMatchObject({
      benches: expect.arrayContaining([
        { benchId: deskId, ...defaultLimits },
        { benchId: spareId, ...defaultLimits },
      ]),
    });
    expect(answer.body).toMatchObject({ benches: { length: 2 } });
  });

  it('saves the limits of the benches named and reads them back', async () => {
    const spareId = await harness.pairBench({ benchId: 'spare' });
    const chosen = {
      taskTimeLimitMinutes: 90,
      chatSilenceLimitMinutes: 480,
      chatIdleTimeoutMinutes: 1,
      maxSlots: 32,
    };

    const saved = await harness.request({
      method: 'PUT',
      url: '/api/tasks/settings',
      payload: {
        defaultBenchId: deskId,
        benches: [{ benchId: deskId, ...chosen }],
      },
    });
    const read = await harness.request({
      method: 'GET',
      url: '/api/tasks/settings',
    });

    const expected = {
      defaultBenchId: deskId,
      benches: expect.arrayContaining([
        { benchId: deskId, ...chosen },
        { benchId: spareId, ...defaultLimits },
      ]),
    };
    expect(saved.body).toMatchObject(expected);
    expect(read.body).toMatchObject(expected);
  });
});

describe('/api/tasks/settings bench slots', () => {
  it('keeps the slots a save leaves out, and returns them to two with null', async () => {
    const { maxSlots: _slots, ...limits } = defaultLimits;
    const save = (change: { maxSlots?: number | null }) =>
      harness.request({
        method: 'PUT',
        url: '/api/tasks/settings',
        payload: {
          defaultBenchId: null,
          benches: [{ benchId: deskId, ...limits, ...change }],
        },
      });

    await save({ maxSlots: 6 });
    const kept = await save({});
    const cleared = await save({ maxSlots: null });

    expect(kept.body).toMatchObject({ benches: [{ maxSlots: 6 }] });
    expect(cleared.body).toMatchObject({ benches: [{ maxSlots: 2 }] });
  });
});

describe('/api/tasks/settings refused limits', () => {
  it.each([
    ['a task limit under five minutes', { taskTimeLimitMinutes: 4 }],
    ['a task limit over 480 minutes', { taskTimeLimitMinutes: 481 }],
    ['a silence limit under five minutes', { chatSilenceLimitMinutes: 4 }],
    ['a silence limit over 480 minutes', { chatSilenceLimitMinutes: 481 }],
    ['an idle timeout of zero', { chatIdleTimeoutMinutes: 0 }],
    ['an idle timeout over 120 minutes', { chatIdleTimeoutMinutes: 121 }],
    ['no slots', { maxSlots: 0 }],
    ['over 32 slots', { maxSlots: 33 }],
  ])('refuses %s and saves nothing', async (_name, change) => {
    const refused = await harness.request({
      method: 'PUT',
      url: '/api/tasks/settings',
      payload: {
        defaultBenchId: null,
        benches: [{ benchId: deskId, ...defaultLimits, ...change }],
      },
    });
    const read = await harness.request({
      method: 'GET',
      url: '/api/tasks/settings',
    });

    expect(refused.statusCode).toBe(400);
    expect(read.body).toMatchObject({
      benches: [{ benchId: deskId, ...defaultLimits }],
    });
  });

  it('answers 404 and saves nothing for a bench of another workspace in the limits', async () => {
    const theirBench = await HarnessPeople.pairOutsiderBench(
      harness,
      'eve-desk',
    );

    const refused = await harness.request({
      method: 'PUT',
      url: '/api/tasks/settings',
      payload: {
        defaultBenchId: null,
        benches: [
          { benchId: deskId, ...defaultLimits, taskTimeLimitMinutes: 99 },
          { benchId: theirBench, ...defaultLimits },
        ],
      },
    });
    const read = await harness.request({
      method: 'GET',
      url: '/api/tasks/settings',
    });

    expect(refused.statusCode).toBe(404);
    expect(read.body).toMatchObject({
      benches: [{ benchId: deskId, ...defaultLimits }],
    });
  });
});

describe('/api/tasks/settings refused slots', () => {
  it('names each bench’s refused slots by its place in the save', async () => {
    const spareId = await harness.pairBench({ benchId: 'spare' });

    const refused = await harness.request({
      method: 'PUT',
      url: '/api/tasks/settings',
      payload: {
        defaultBenchId: null,
        benches: [
          { benchId: deskId, ...defaultLimits, maxSlots: 33 },
          { benchId: spareId, ...defaultLimits, maxSlots: 0 },
        ],
      },
    });

    expect(refused.statusCode).toBe(400);
    expect(refused.body).toMatchObject({
      code: 'FST_ERR_VALIDATION',
      message:
        'body/benches/0/maxSlots Too big: expected number to be <=32, body/benches/1/maxSlots Too small: expected number to be >=1',
    });
  });
});

describe('GET /api/tasks/benches', () => {
  it("lists only the workspace's benches with presence, permission and readiness", async () => {
    const bare = await harness.pairBench({
      benchId: 'bare',
      tasks: false,
      reports: false,
    });
    await HarnessPeople.pairOutsiderBench(harness, 'eve-desk');
    await harness.report({
      benchPrincipalId: deskId,
      payload: { tasks: { ready: false, reason: 'Node is missing' } },
    });

    const answer = await harness.request({
      method: 'GET',
      url: '/api/tasks/benches',
    });

    expect(answer.body).toEqual({
      benches: expect.arrayContaining([
        {
          benchId: deskId,
          name: 'desk',
          online: true,
          allowed: true,
          refusalCode: null,
          ready: false,
          reason: 'Node is missing',
          chat: false,
          slots: { capacity: 2, used: 0 },
        },
        {
          benchId: bare,
          name: 'bare',
          online: false,
          allowed: false,
          refusalCode: 'TASK_BENCH_NOT_PAIRED',
          ready: false,
          reason: unreadyReason,
          chat: false,
          slots: { capacity: 2, used: 0 },
        },
      ]),
    });
    expect(answer.body).toMatchObject({ benches: { length: 2 } });
  });
});

describe('GET /api/tasks/benches readiness', () => {
  it('reads a bench that reported without the tasks field as not ready', async () => {
    await harness.report({ benchPrincipalId: deskId });

    const answer = await harness.request({
      method: 'GET',
      url: '/api/tasks/benches',
    });

    expect(answer.body).toMatchObject({
      benches: [{ online: true, ready: false, reason: unreadyReason }],
    });
  });

  it('reads a ready bench with no reason', async () => {
    await harness.report({
      benchPrincipalId: deskId,
      payload: { tasks: { ready: true } },
    });

    const answer = await harness.request({
      method: 'GET',
      url: '/api/tasks/benches',
    });

    expect(answer.body).toMatchObject({
      benches: [{ ready: true, reason: null }],
    });
  });
});

describe('GET /api/tasks/benches slots', () => {
  it('reads the chosen slots and the weight the bench holds', async () => {
    await harness.world.benchSettings.put({
      updatedBy: harness.ownerId(),
      workspaceId: foundingWorkspaceId,
      benchId: deskId,
      settings: {
        taskTimeLimitMinutes: 30,
        chatSilenceLimitMinutes: 60,
        chatIdleTimeoutMinutes: 15,
        maxSlots: 5,
      },
    });
    const { taskId } = await harness.startedTask({
      question: 'Which queue suits a long run?',
      benchId: deskId,
    });
    await harness.world.tasks.claim({
      workspaceId: foundingWorkspaceId,
      benchId: deskId,
      taskId,
      now: new Date(),
    });

    const answer = await harness.request({
      method: 'GET',
      url: '/api/tasks/benches',
    });

    expect(answer.body).toMatchObject({
      benches: [{ slots: { capacity: 5, used: 1 } }],
    });
  });
});
