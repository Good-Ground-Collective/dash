import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ChatScenarios } from '#src/tasks/__tests__/support/chat/chat-scenarios.ts';
import { Colleague } from '#src/tasks/__tests__/support/people/colleague.ts';
import { TaskImageFixtures } from '#src/tasks/__tests__/support/images/task-image-fixtures.ts';
import { HarnessPeople } from '#src/tasks/__tests__/support/people/harness-people.ts';
import { MissionStartHarness } from '#src/tasks/__tests__/support/missions/mission-start-harness.ts';
import { TaskQueueing } from '#src/tasks/__tests__/support/task-queueing.ts';
import type { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

/** What a start answers when the workspace already runs a mission on the objective. */
const runningMissionSchema = z.object({
  code: z.literal('MISSION_ALREADY_RUNNING'),
  threadId: z.uuid(),
  taskId: z.uuid(),
});

let missions: MissionStartHarness;
let harness: TasksHarness;
let colleague: Colleague;
let deskId: string;
beforeEach(async () => {
  missions = await MissionStartHarness.start();
  harness = missions.harness;
  deskId = missions.deskId;
  colleague = new Colleague({ missions });
  await harness.world.claudeTokens.lend({
    agentId: missions.agentId,
    ownerUserId: harness.ownerId(),
  });
});
afterEach(async () => {
  await harness.stop();
});

describe('a colleague in the chat Ada started', () => {
  it('writes in it under their own name, interrupts it and cancels it', async () => {
    const { taskId } = await ChatScenarios.held(harness, deskId);

    const sent = await colleague.post(`/api/tasks/${taskId}/messages`, {
      text: 'And the tests?',
    });
    const transcript = await colleague.get(
      `/api/tasks/${taskId}/transcript`,
      harness.cookie,
    );
    const interrupted = await colleague.post(`/api/tasks/${taskId}/interrupt`);
    const cancelled = await colleague.post(`/api/tasks/${taskId}/cancel`);

    expect(sent.statusCode).toBe(201);
    expect(transcript.body).toMatchObject({
      entries: [{ author: { userId: harness.otherId(), name: 'Grace' } }],
    });
    expect([interrupted.statusCode, cancelled.statusCode]).toEqual([200, 200]);
    expect(await colleague.stored(taskId)).toMatchObject({
      ownerUserId: harness.ownerId(),
      cancelRequestedAt: expect.any(Date),
      interruptRequestedAt: expect.any(Date),
    });
  });

  it('uploads an image and reads it back, as Ada can', async () => {
    const { taskId } = await ChatScenarios.held(harness, deskId);
    const body = await TaskImageFixtures.png();
    const url = `/api/tasks/${taskId}/images/${TaskImageFixtures.sha256(body)}`;

    const uploaded = await harness.putImage({
      taskId,
      body,
      cookie: harness.otherCookie,
    });
    const reads = await Promise.all(
      [harness.otherCookie, harness.cookie].map((cookie) =>
        harness.app.inject({ method: 'GET', url, headers: { cookie } }),
      ),
    );

    expect(uploaded.statusCode).toBe(201);
    expect(reads.map((read) => read.statusCode)).toEqual([200, 200]);
  });
});

describe('a colleague continuing Ada’s research', () => {
  it('retries and follows up with Ada still the starter and themselves the author, and marks it answered', async () => {
    const { threadId, taskId } = await harness.startedTask({
      question: 'Which queue?',
      benchId: deskId,
    });
    await colleague.post(`/api/tasks/${taskId}/cancel`);

    const retried = await colleague.post(`/api/tasks/${taskId}/retry`);
    const retry = await colleague.latestOf(threadId);
    await TaskQueueing.finished(harness.world, {
      taskId: retry?.id ?? '',
      benchId: deskId,
    });
    const followed = await colleague.post(
      `/api/tasks/threads/${threadId}/follow-ups`,
      { question: 'And then?', benchId: deskId },
    );
    const followUp = await colleague.latestOf(threadId);
    const answered = await colleague.post(
      `/api/tasks/threads/${threadId}/answered`,
    );

    expect([retried.statusCode, followed.statusCode]).toEqual([201, 201]);
    for (const task of [retry, followUp]) {
      expect(task).toMatchObject({
        ownerUserId: harness.ownerId(),
        authorUserId: harness.otherId(),
      });
    }
    expect(answered.statusCode).toBe(200);
  });
});

describe('a colleague and the bench Ada paired', () => {
  it('saves its limits under their own name, for Ada to read', async () => {
    const saved = await harness.request({
      method: 'PUT',
      url: '/api/tasks/settings',
      cookie: harness.otherCookie,
      payload: {
        defaultBenchId: deskId,
        benches: [
          {
            benchId: deskId,
            taskTimeLimitMinutes: 90,
            chatSilenceLimitMinutes: 60,
            chatIdleTimeoutMinutes: 15,
          },
        ],
      },
    });
    const adas = await colleague.get('/api/tasks/settings', harness.cookie);

    expect(saved.statusCode).toBe(200);
    expect(adas.body).toMatchObject({
      defaultBenchId: null,
      benches: [{ benchId: deskId, taskTimeLimitMinutes: 90 }],
    });
    expect(await harness.world.benchSettingsSavedBy(deskId)).toBe(
      harness.otherId(),
    );
  });
});

describe('a colleague starting a mission Ada already runs', () => {
  it('is sent to its thread, and can open, pause, resume and stop it', async () => {
    const taskId = await colleague.adasMission();

    const refused = await missions.begin({}, undefined, harness.otherCookie);
    const running = runningMissionSchema.parse(refused.body);
    const opened = await colleague.get(
      `/api/tasks/threads/${running.threadId}`,
    );
    const answers = [];
    for (const control of ['pause', 'resume', 'stop']) {
      answers.push(
        await colleague.post(`/api/tasks/${running.taskId}/${control}`),
      );
    }

    expect(refused.statusCode).toBe(409);
    expect(running.taskId).toBe(taskId);
    expect(opened.statusCode).toBe(200);
    expect(answers.map((answer) => answer.statusCode)).toEqual([202, 202, 202]);
    expect(await colleague.stored(taskId)).toMatchObject({
      state: 'cancelled',
      ownerUserId: harness.ownerId(),
    });
  });
});

describe('someone in another workspace', () => {
  it('reads and touches nothing of this one through any route', async () => {
    const { taskId, claimId } = await ChatScenarios.held(harness, deskId);
    const thread = (await colleague.stored(taskId)).threadId;
    const mission = await colleague.adasMission();
    const image = await TaskImageFixtures.png();
    await harness.putImage({ taskId, body: image });
    const imageUrl = `/api/tasks/${taskId}/images/${TaskImageFixtures.sha256(image)}`;
    const { cookie } = await HarnessPeople.outsider(harness);
    const before = await Promise.all(
      [taskId, mission].map((id) => colleague.stored(id)),
    );

    const answers = await Promise.all([
      ...[
        `/api/tasks/threads/${thread}`,
        `/api/tasks/${taskId}`,
        `/api/tasks/${taskId}/transcript`,
        imageUrl,
      ].map((url) => colleague.get(url, cookie)),
      ...[
        `/api/tasks/threads/${thread}/follow-ups`,
        `/api/tasks/threads/${thread}/answered`,
        `/api/tasks/${taskId}/retry`,
        `/api/tasks/${taskId}/cancel`,
        `/api/tasks/${taskId}/interrupt`,
        ...['pause', 'resume', 'stop'].map(
          (control) => `/api/tasks/${mission}/${control}`,
        ),
      ].map((url) =>
        colleague.post(url, { question: 'Why?', benchId: deskId }, cookie),
      ),
      colleague.post(`/api/tasks/${taskId}/messages`, { text: 'Hi' }, cookie),
      harness.putImage({ taskId, body: image, cookie }),
    ]);

    expect(new Set(answers.map((answer) => answer.statusCode))).toEqual(
      new Set([404]),
    );
    expect((await colleague.get('/api/tasks/threads', cookie)).body).toEqual({
      threads: [],
    });
    expect(
      await Promise.all([taskId, mission].map((id) => colleague.stored(id))),
    ).toEqual(before);
    expect(
      await harness.world.chatMessages.pending({
        workspaceId: foundingWorkspaceId,
        taskId,
      }),
    ).toEqual([]);
    expect(claimId).not.toBeNull();
  });
});

const starterLeft = {
  statusCode: 409,
  body: { code: 'TASK_STARTER_LEFT' },
};

describe('work whose starter left the workspace', () => {
  it('takes no message, retry or follow-up, and can still be cancelled', async () => {
    const { taskId } = await ChatScenarios.held(harness, deskId);
    const research = await harness.startedTask({
      question: 'Which queue?',
      benchId: deskId,
    });
    await colleague.post(`/api/tasks/${research.taskId}/cancel`);
    const held = () =>
      harness.world.tasks.listForThread({
        workspaceId: foundingWorkspaceId,
        threadId: research.threadId,
      });
    colleague.remove(harness.ownerId());

    await expect(
      colleague.post(`/api/tasks/${taskId}/messages`, { text: 'Hi' }),
    ).resolves.toMatchObject(starterLeft);
    await expect(
      colleague.post(`/api/tasks/${research.taskId}/retry`),
    ).resolves.toMatchObject(starterLeft);
    await expect(
      colleague.post(`/api/tasks/threads/${research.threadId}/follow-ups`, {
        question: 'And then?',
        benchId: deskId,
      }),
    ).resolves.toMatchObject(starterLeft);

    expect(
      await harness.world.chatMessages.pending({
        workspaceId: foundingWorkspaceId,
        taskId,
      }),
    ).toEqual([]);
    expect(await held()).toHaveLength(1);
    await expect(
      colleague.post(`/api/tasks/${taskId}/cancel`),
    ).resolves.toMatchObject({ statusCode: 200 });
  });

  it('is not resumed, and can still be stopped', async () => {
    const taskId = await colleague.adasMission();
    await colleague.post(`/api/tasks/${taskId}/pause`);
    const paused = await colleague.stored(taskId);
    colleague.remove(harness.ownerId());

    await expect(
      colleague.post(`/api/tasks/${taskId}/resume`),
    ).resolves.toMatchObject(starterLeft);
    expect(await colleague.stored(taskId)).toEqual(paused);
    await expect(
      colleague.post(`/api/tasks/${taskId}/stop`),
    ).resolves.toMatchObject({ statusCode: 202 });
  });
});

describe('an upload to a chat whose starter left the workspace', () => {
  it('takes no image from a colleague, and stores nothing', async () => {
    const { taskId } = await ChatScenarios.held(harness, deskId);
    const body = await TaskImageFixtures.png();
    colleague.remove(harness.ownerId());

    const uploaded = await harness.putImage({
      taskId,
      body,
      cookie: harness.otherCookie,
    });

    expect(uploaded).toMatchObject(starterLeft);
    expect(harness.images.store?.objects.size).toBe(0);
    await expect(
      harness.world.images.find({
        workspaceId: foundingWorkspaceId,
        taskId,
        sha256: TaskImageFixtures.sha256(body),
      }),
    ).resolves.toBeNull();
  });
});
