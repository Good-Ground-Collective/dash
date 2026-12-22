import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TaskImageFixtures } from '#src/tasks/__tests__/support/images/task-image-fixtures.ts';
import { ChatScenarios } from '#src/tasks/__tests__/support/chat/chat-scenarios.ts';
import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import { taskImageMaxBytes } from '#src/tasks/images/definitions/task-image-limits/task-image-limits.ts';

const unknownId = '00000000-0000-4000-8000-00000000dead';

let harness: TasksHarness;
let deskId: string;
let taskId: string;
beforeEach(async () => {
  harness = await TasksHarness.start();
  deskId = await harness.pairBench({ benchId: 'desk' });
  taskId = await ChatScenarios.started(harness, deskId);
});
afterEach(async () => {
  await harness.stop();
});

describe('PUT /api/tasks/:taskId/images/:sha256', () => {
  it('stores an image and answers its id, then answers 200 for the same image again', async () => {
    const png = await TaskImageFixtures.png();
    const sha256 = TaskImageFixtures.sha256(png);

    const first = await harness.putImage({ taskId, body: png });
    const second = await harness.putImage({ taskId, body: png });

    expect(first).toMatchObject({
      statusCode: 201,
      body: { id: sha256, sha256, mediaType: 'image/png', bytes: png.length },
    });
    expect(second.statusCode).toBe(200);
    expect(harness.images.store?.objects.size).toBe(1);
  });

  it('stores a JPEG and a WebP whatever content type the request carries', async () => {
    const jpeg = await harness.putImage({
      taskId,
      body: await TaskImageFixtures.jpeg(),
      contentType: 'application/octet-stream',
    });
    const webp = await harness.putImage({
      taskId,
      body: await TaskImageFixtures.webp(),
      contentType: 'image/webp',
    });

    expect(jpeg).toMatchObject({
      statusCode: 201,
      body: { mediaType: 'image/jpeg' },
    });
    expect(webp).toMatchObject({
      statusCode: 201,
      body: { mediaType: 'image/webp' },
    });
  });
});

describe('PUT /api/tasks/:taskId/images/:sha256 refusals', () => {
  it('answers 422 with a reason for a wrong hash, another type and an image just over 5 MiB, and stores nothing', async () => {
    const png = await TaskImageFixtures.png();

    const wrongHash = await harness.putImage({
      taskId,
      body: png,
      sha256: TaskImageFixtures.sha256(await TaskImageFixtures.png(9)),
    });
    const wrongType = await harness.putImage({
      taskId,
      body: await TaskImageFixtures.gif(),
      contentType: 'image/gif',
    });
    const oversize = await harness.putImage({
      taskId,
      body: await TaskImageFixtures.pngOfAtLeast(taskImageMaxBytes),
    });

    expect(wrongHash).toMatchObject({
      statusCode: 422,
      body: { issue: 'hash-mismatch', message: expect.any(String) },
    });
    expect(wrongType).toMatchObject({
      statusCode: 422,
      body: { issue: 'unsupported-media-type' },
    });
    expect(oversize).toMatchObject({
      statusCode: 422,
      body: { issue: 'too-large' },
    });
    expect(harness.images.store?.objects.size).toBe(0);
  });

  it('answers 404 for another person’s task and for none, and 401 without a session', async () => {
    const png = await TaskImageFixtures.png();

    const foreign = await harness.putImage({
      taskId,
      body: png,
      cookie: harness.otherCookie,
    });
    const unknown = await harness.putImage({ taskId: unknownId, body: png });
    const signedOut = await harness.putImage({
      taskId,
      body: png,
      cookie: null,
    });

    expect(foreign.statusCode).toBe(404);
    expect(unknown.statusCode).toBe(404);
    expect(signedOut.statusCode).toBe(401);
    expect(harness.images.store?.objects.size).toBe(0);
  });
});

describe('without artifact storage', () => {
  beforeEach(async () => {
    await harness.stop();
    harness = await TasksHarness.start({ imagesConfigured: false });
    deskId = await harness.pairBench({ benchId: 'desk' });
    taskId = await ChatScenarios.started(harness, deskId);
  });

  it('answers 503 with a reason and the task view says images are unavailable', async () => {
    const upload = await harness.putImage({
      taskId,
      body: await TaskImageFixtures.png(),
    });
    const view = await harness.request({
      method: 'GET',
      url: `/api/tasks/${taskId}`,
    });

    expect(upload).toMatchObject({
      statusCode: 503,
      body: { code: 'TASK_IMAGES_UNAVAILABLE', message: expect.any(String) },
    });
    expect(view).toMatchObject({
      statusCode: 200,
      body: { imagesAvailable: false },
    });
  });
});

describe('GET /api/tasks/:taskId', () => {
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
});

describe('POST /api/tasks/:taskId/messages with images', () => {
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
});
