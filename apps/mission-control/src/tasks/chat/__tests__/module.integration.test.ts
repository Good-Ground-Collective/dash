import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ChatScenarios } from '#src/tasks/__tests__/support/chat/chat-scenarios.ts';
import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';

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
    expect(await harness.world.chatMessages.pending(taskId)).toMatchObject([
      { imageIds: ids },
    ]);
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
    expect(await harness.world.chatMessages.pending(taskId)).toEqual([]);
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
    expect(await harness.world.chatMessages.pending(taskId)).toEqual([]);
  });
});
