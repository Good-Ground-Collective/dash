import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  BenchTasksHarness,
  type PairedBench,
} from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';
import { TaskImageFixtures } from '#src/tasks/__tests__/support/images/task-image-fixtures.ts';

let harness: BenchTasksHarness;
let desk: PairedBench;
let spare: PairedBench;

beforeEach(async () => {
  harness = await BenchTasksHarness.start();
  desk = await harness.pair({ name: 'desk', tasks: true });
  spare = await harness.pair({ name: 'spare', tasks: true });
});

afterEach(async () => {
  await harness.stop();
});

describe('GET …/images/:sha256', () => {
  it('streams the image’s bytes with its content type to the bench that holds the chat', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });
    const jpeg = await TaskImageFixtures.jpeg();
    const sha256 = await harness.chat.uploadedImage({
      taskId: task.id,
      body: jpeg,
    });

    const answer = await harness.chat.image({
      bench: desk,
      taskId: task.id,
      claimId,
      sha256,
    });

    expect(answer.statusCode).toBe(200);
    expect(answer.contentType).toContain('image/jpeg');
    expect(answer.bytes.equals(jpeg)).toBe(true);
  });

  it('answers 404 to a bench that holds the task under another claim, and to one that does not hold it', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });
    const sha256 = await harness.chat.uploadedImage({
      taskId: task.id,
      body: await TaskImageFixtures.png(),
    });

    const wrongClaim = await harness.chat.image({
      bench: desk,
      taskId: task.id,
      claimId: crypto.randomUUID(),
      sha256,
    });
    const otherBench = await harness.chat.image({
      bench: spare,
      taskId: task.id,
      claimId,
      sha256,
    });

    expect(wrongClaim.statusCode).toBe(404);
    expect(otherBench.statusCode).toBe(404);
    expect(otherBench.bytes.length).toBeLessThan(500);
  });
});

describe('GET …/images/:sha256 refusals', () => {
  it('answers 404 for an image the task does not have, including one of the owner’s other chats', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });
    const other = await harness.chat.claimed({ bench: spare });
    const elsewhere = await harness.chat.uploadedImage({
      taskId: other.task.id,
      body: await TaskImageFixtures.png(3),
    });

    const unknown = await harness.chat.image({
      bench: desk,
      taskId: task.id,
      claimId,
      sha256: 'f'.repeat(64),
    });
    const ofAnotherChat = await harness.chat.image({
      bench: desk,
      taskId: task.id,
      claimId,
      sha256: elsewhere,
    });

    expect([unknown.statusCode, ofAnotherChat.statusCode]).toEqual([404, 404]);
  });

  it('refuses another bench’s key in the path with 403 and a key without bench:tasks', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });
    const sha256 = await harness.chat.uploadedImage({
      taskId: task.id,
      body: await TaskImageFixtures.png(),
    });
    const untasked = await harness.pair({ name: 'plain', tasks: false });

    const asOtherBench = await harness.chat.image({
      bench: spare,
      benchId: desk.principalId,
      taskId: task.id,
      claimId,
      sha256,
    });
    const withoutScope = await harness.chat.image({
      bench: untasked,
      taskId: task.id,
      claimId,
      sha256,
    });
    const withoutKey = await harness.chat.image({
      bench: desk,
      taskId: task.id,
      claimId,
      sha256,
      headers: {},
    });

    expect([
      asOtherBench.statusCode,
      withoutScope.statusCode,
      withoutKey.statusCode,
    ]).toEqual([403, 403, 401]);
  });
});
