import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { HarnessPeople } from '#src/tasks/__tests__/support/people/harness-people.ts';
import { TaskImageFixtures } from '#src/tasks/__tests__/support/images/task-image-fixtures.ts';
import { createdTaskSchema } from '#src/tasks/contracts/task-routes.ts';
import { ChatScenarios } from '#src/tasks/__tests__/support/chat/chat-scenarios.ts';
import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import {
  taskImageMaxBytes,
  taskImageUploadHeadroomBytes,
} from '#src/tasks/images/definitions/task-image-limits/task-image-limits.ts';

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

describe('GET /api/tasks/:taskId/images/:sha256', () => {
  const read = (props: {
    taskId: string;
    sha256: string;
    cookie?: string | null;
  }) =>
    harness.app.inject({
      method: 'GET',
      url: `/api/tasks/${props.taskId}/images/${props.sha256}`,
      headers: {
        cookie:
          props.cookie === undefined ? harness.cookie : (props.cookie ?? ''),
      },
    });

  it('gives the owner back the bytes of an image they sent, with its own content type', async () => {
    const jpeg = await TaskImageFixtures.jpeg();
    await harness.putImage({ taskId, body: jpeg });

    const answer = await read({
      taskId,
      sha256: TaskImageFixtures.sha256(jpeg),
    });

    expect(answer.statusCode).toBe(200);
    expect(answer.headers['content-type']).toContain('image/jpeg');
    expect(answer.rawPayload.equals(jpeg)).toBe(true);
  });

  it('answers 404 to another workspace, for an unknown image and for another chat’s image, and 401 without a session', async () => {
    const { cookie: outsiderCookie } = await HarnessPeople.outsider(harness);
    const png = await TaskImageFixtures.png();
    const sha256 = TaskImageFixtures.sha256(png);
    await harness.putImage({ taskId, body: png });
    const otherChat = await ChatScenarios.started(harness, deskId);

    const foreign = await read({
      taskId,
      sha256,
      cookie: outsiderCookie,
    });
    const unknown = await read({
      taskId,
      sha256: TaskImageFixtures.sha256(await TaskImageFixtures.png(7)),
    });
    const elsewhere = await read({ taskId: otherChat, sha256 });
    const signedOut = await read({ taskId, sha256, cookie: null });

    expect(foreign.statusCode).toBe(404);
    expect(unknown.statusCode).toBe(404);
    expect(elsewhere.statusCode).toBe(404);
    expect(signedOut.statusCode).toBe(401);
    expect(foreign.rawPayload.length).toBeLessThan(500);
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
});

describe('PUT /api/tasks/:taskId/images/:sha256 for what it cannot take', () => {
  it('answers 413 for a body over the cap and its headroom, and stores nothing', async () => {
    const answer = await harness.putImage({
      taskId,
      body: Buffer.alloc(taskImageMaxBytes + taskImageUploadHeadroomBytes + 1),
    });

    expect(answer.statusCode).toBe(413);
    expect(harness.images.store?.objects.size).toBe(0);
  });

  it('answers 409 for a task that is not a chat and for a chat that ended, and stores nothing', async () => {
    const png = await TaskImageFixtures.png();
    const research = await harness.createTask({
      question: 'Which?',
      benchId: deskId,
    });
    const ended = await ChatScenarios.started(harness, deskId);
    await harness.request({
      method: 'POST',
      url: `/api/tasks/${ended}/cancel`,
    });

    const notChat = await harness.putImage({
      taskId: createdTaskSchema.parse(research.body).task.id,
      body: png,
    });
    const afterEnd = await harness.putImage({ taskId: ended, body: png });

    expect(notChat).toMatchObject({
      statusCode: 409,
      body: { code: 'TASK_NOT_CHAT' },
    });
    expect(afterEnd.statusCode).toBe(409);
    expect(harness.images.store?.objects.size).toBe(0);
  });

  it('answers 404 for another workspace’s task and for none, and 401 without a session', async () => {
    const { cookie: outsiderCookie } = await HarnessPeople.outsider(harness);
    const png = await TaskImageFixtures.png();

    const foreign = await harness.putImage({
      taskId,
      body: png,
      cookie: outsiderCookie,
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

  it('answers 503 with a reason', async () => {
    const upload = await harness.putImage({
      taskId,
      body: await TaskImageFixtures.png(),
    });

    expect(upload).toMatchObject({
      statusCode: 503,
      body: { code: 'TASK_IMAGES_UNAVAILABLE', message: expect.any(String) },
    });
  });
});
