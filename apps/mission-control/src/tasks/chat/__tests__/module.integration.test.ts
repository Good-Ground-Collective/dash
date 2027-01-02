import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ChatSettingsRouteCases } from '#src/tasks/__tests__/support/cases/chat-settings/chat-settings-route-cases.ts';
import {
  BenchTasksHarness,
  type PairedBench,
} from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';
import { ChatScenarios } from '#src/tasks/__tests__/support/chat/chat-scenarios.ts';
import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let harness: TasksHarness;
let deskId: string;
beforeEach(async () => {
  harness = await TasksHarness.start();
  deskId = await harness.pairBench({ benchId: 'desk' });
});
afterEach(async () => {
  await harness.stop();
});

describe('the task view of a chat', () => {
  let taskId: string;
  beforeEach(async () => {
    taskId = await ChatScenarios.started(harness, deskId);
  });

  it('says images are available when artifact storage is configured', async () => {
    const view = await harness.request({
      method: 'GET',
      url: `/api/tasks/${taskId}`,
    });

    expect(view).toMatchObject({
      statusCode: 200,
      body: { imagesAvailable: true },
    });
  });

  it('says images are unavailable without artifact storage', async () => {
    await harness.stop();
    harness = await TasksHarness.start({ imagesConfigured: false });
    deskId = await harness.pairBench({ benchId: 'desk' });
    taskId = await ChatScenarios.started(harness, deskId);

    const view = await harness.request({
      method: 'GET',
      url: `/api/tasks/${taskId}`,
    });

    expect(view).toMatchObject({
      statusCode: 200,
      body: { imagesAvailable: false },
    });
  });
});

describe('POST /api/tasks/:taskId/messages with images', () => {
  let taskId: string;
  beforeEach(async () => {
    taskId = await ChatScenarios.started(harness, deskId);
  });

  it('accepts up to 4 images the owner uploaded for the chat', async () => {
    const ids = [
      await harness.uploadedImage({ taskId, shade: 1 }),
      await harness.uploadedImage({ taskId, shade: 2 }),
      await harness.uploadedImage({ taskId, shade: 3 }),
      await harness.uploadedImage({ taskId, shade: 4 }),
    ];

    const answer = await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/messages`,
      payload: { text: 'Look at these', imageIds: ids },
    });

    expect(answer).toMatchObject({
      statusCode: 201,
      body: { imageIds: ids },
    });
    expect(
      await harness.world.chatMessages.pending({
        workspaceId: foundingWorkspaceId,
        taskId,
      }),
    ).toMatchObject([{ imageIds: ids }]);
  });
});

describe('POST /api/tasks/:taskId/messages with images it refuses', () => {
  let taskId: string;
  beforeEach(async () => {
    taskId = await ChatScenarios.started(harness, deskId);
  });

  it('answers 422 for a fifth image, an image never uploaded and an image of another chat, and stores no message', async () => {
    const five = [
      await harness.uploadedImage({ taskId, shade: 1 }),
      await harness.uploadedImage({ taskId, shade: 2 }),
      await harness.uploadedImage({ taskId, shade: 3 }),
      await harness.uploadedImage({ taskId, shade: 4 }),
      await harness.uploadedImage({ taskId, shade: 5 }),
    ];
    const otherChat = await ChatScenarios.started(harness, deskId);
    const elsewhere = await harness.uploadedImage({
      taskId: otherChat,
      shade: 6,
    });
    const send = (imageIds: string[]) =>
      harness.request({
        method: 'POST',
        url: `/api/tasks/${taskId}/messages`,
        payload: { text: 'Look', imageIds },
      });

    const answers = [
      await send(five),
      await send(['image-1']),
      await send([elsewhere]),
    ];

    expect(answers.map((answer) => answer.statusCode)).toEqual([422, 422, 422]);
    expect(answers[0]?.body).toMatchObject({ code: 'TASK_IMAGE_REFUSED' });
    expect(
      await harness.world.chatMessages.pending({
        workspaceId: foundingWorkspaceId,
        taskId,
      }),
    ).toEqual([]);
  });

  it('answers 422 for five copies of one uploaded image, and stores no message', async () => {
    const id = await harness.uploadedImage({ taskId, shade: 1 });

    const answer = await harness.request({
      method: 'POST',
      url: `/api/tasks/${taskId}/messages`,
      payload: { text: 'Look', imageIds: [id, id, id, id, id] },
    });

    expect(answer).toMatchObject({
      statusCode: 422,
      body: { code: 'TASK_IMAGE_REFUSED' },
    });
    expect(
      await harness.world.chatMessages.pending({
        workspaceId: foundingWorkspaceId,
        taskId,
      }),
    ).toEqual([]);
  });
});

describe('POST /api/tasks/:taskId/messages sendNow', () => {
  it('stores sendNow, false when it is left out, and shows delivery in the transcript', async () => {
    const { taskId } = await ChatScenarios.held(harness, deskId);
    const url = `/api/tasks/${taskId}/messages`;

    const ordinary = await harness.request({
      method: 'POST',
      url,
      payload: { text: 'Later' },
    });
    const urgent = await harness.request({
      method: 'POST',
      url,
      payload: { text: 'Now', sendNow: true },
    });
    await harness.world.chatMessages.serve({
      workspaceId: foundingWorkspaceId,
      taskId,
      take: 'urgent',
      now: new Date('2026-07-01T10:00:00.000Z'),
    });
    const transcript = await harness.request({
      method: 'GET',
      url: `/api/tasks/${taskId}/transcript`,
    });

    expect(ordinary.body).toMatchObject({
      sendNow: false,
      servedAt: null,
      ackedAt: null,
    });
    expect(urgent.body).toMatchObject({ sendNow: true });
    expect(transcript.body).toMatchObject({
      entries: [
        { text: 'Later', sendNow: false, servedAt: null, ackedAt: null },
        {
          text: 'Now',
          sendNow: true,
          servedAt: '2026-07-01T10:00:00.000Z',
          ackedAt: null,
        },
      ],
    });
  });
});

describe('GET …/messages take', () => {
  let bench: BenchTasksHarness;
  let desk: PairedBench;
  beforeEach(async () => {
    bench = await BenchTasksHarness.start();
    desk = await bench.pair({ name: 'desk', tasks: true });
  });
  afterEach(async () => {
    await bench.stop();
  });

  it('serves urgent only the message sent with sendNow, and all every waiting one', async () => {
    const { task, claimId } = await bench.chat.claimed({ bench: desk });
    const call = { bench: desk, taskId: task.id, claimId };
    await bench.chat.say({ taskId: task.id, text: 'Later' });
    await bench.chat.say({ taskId: task.id, text: 'Now', sendNow: true });

    const urgent = await bench.chat.messages({ ...call, take: 'urgent' });
    const all = await bench.chat.messages({ ...call, take: 'all' });

    expect(urgent.body).toMatchObject({
      messages: [{ text: 'Now', sendNow: true }],
    });
    expect(all.body).toMatchObject({
      messages: [
        { text: 'Later', sendNow: false },
        { text: 'Now', sendNow: true },
      ],
    });
  });

  it('answers the interrupt on urgent, and 400 to an unknown take', async () => {
    const { task, claimId } = await bench.chat.claimed({ bench: desk });
    const call = { bench: desk, taskId: task.id, claimId };
    await bench.world.chatTasks.requestInterrupt({
      workspaceId: foundingWorkspaceId,
      taskId: task.id,
      now: new Date(),
    });

    const urgent = await bench.chat.messages({ ...call, take: 'urgent' });
    const unknown = await bench.chat.messages({ ...call, take: 'some' });

    expect(urgent.body).toEqual({
      messages: [],
      interrupt: true,
      control: null,
    });
    expect(unknown.statusCode).toBe(400);
  });
});

ChatSettingsRouteCases.define(() => ({ harness, deskId }));
