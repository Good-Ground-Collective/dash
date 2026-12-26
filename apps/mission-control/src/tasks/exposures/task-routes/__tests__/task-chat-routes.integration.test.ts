import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ChatEditHarness } from '#src/tasks/__tests__/support/chat/chat-edit-harness.ts';
import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';

const transcriptSchema = z.object({
  entries: z.array(z.object({ deliveredAt: z.unknown() })),
});

let harness: TasksHarness;
let chat: ChatEditHarness;

beforeEach(async () => {
  harness = await TasksHarness.start();
  chat = await ChatEditHarness.over(harness);
});

afterEach(async () => {
  await harness.stop();
});

describe('owner message delivery', () => {
  it('shows deliveredAt on a line once the bench acknowledges it, and tells the owner', async () => {
    const sent = await chat.say('One');
    await chat.storeReply();
    const before = await chat.transcript();
    const messageIds = (await chat.fetch('all')).map((message) => message.id);

    const status = await chat.acknowledge(messageIds);

    expect(status).toBe(204);
    expect(sent.body).toMatchObject({ deliveredAt: null });
    expect(before.body).toMatchObject({
      entries: [{ deliveredAt: null }, { deliveredAt: null }],
    });
    const after = transcriptSchema.parse((await chat.transcript()).body);
    expect(after.entries).toEqual([
      { deliveredAt: expect.any(String) },
      { deliveredAt: null },
    ]);
    expect(
      z.iso.datetime().safeParse(after.entries[0]?.deliveredAt).success,
    ).toBe(true);
    expect(harness.eventsOf('task.message-delivered')).toMatchObject([
      {
        audience: { kind: 'person', userId: harness.ownerId() },
        data: { taskId: chat.taskId, seqs: [1] },
      },
    ]);
  });
});

describe('PATCH /api/tasks/:taskId/messages/:seq', () => {
  it('answers the edited line, tells the owner, and gives the bench the new text', async () => {
    await chat.say('Old');

    const answer = await chat.edit({ seq: 1 });

    expect(answer).toMatchObject({
      statusCode: 200,
      body: { seq: 1, text: 'New', sendNow: false, deliveredAt: null },
    });
    expect((await chat.transcript()).body).toMatchObject({
      entries: [{ text: 'New' }],
    });
    const stored = await harness.storedTask(chat.taskId);
    expect(harness.eventsOf('task.message-edited')).toEqual([
      {
        type: 'task.message-edited',
        audience: { kind: 'person', userId: harness.ownerId() },
        data: { taskId: chat.taskId, threadId: stored?.threadId, seq: 1 },
      },
    ]);
    expect(await chat.fetch('all')).toMatchObject([{ text: 'New' }]);
  });

  it('has a sendNow edit served on the bench’s next urgent read', async () => {
    await chat.say('Old');
    expect(await chat.fetch('urgent')).toEqual([]);

    const answer = await chat.edit({
      seq: 1,
      body: { text: 'New', sendNow: true },
    });

    expect(answer.body).toMatchObject({ sendNow: true });
    expect(await chat.fetch('urgent')).toMatchObject([{ text: 'New' }]);
  });
});

describe('PATCH /api/tasks/:taskId/messages/:seq refusals', () => {
  it('answers 409 once the bench has fetched the message', async () => {
    await chat.say('Old');
    await chat.fetch('all');

    expect(await chat.edit({ seq: 1 })).toMatchObject({
      statusCode: 409,
      body: { code: 'TASK_MESSAGE_ALREADY_TAKEN' },
    });
    expect((await chat.transcript()).body).toMatchObject({
      entries: [{ text: 'Old' }],
    });
    expect(harness.eventsOf('task.message-edited')).toEqual([]);
  });

  it('answers 404 for a line that is not the owner’s, for none and for another person', async () => {
    await chat.say('Old');
    await chat.storeReply();

    const answers = [
      await chat.edit({ seq: 2 }),
      await chat.edit({ seq: 9 }),
      await chat.edit({ seq: 1, cookie: harness.otherCookie }),
    ];

    expect(answers).toMatchObject([
      { statusCode: 404, body: { code: 'TASK_MESSAGE_NOT_FOUND' } },
      { statusCode: 404, body: { code: 'TASK_MESSAGE_NOT_FOUND' } },
      { statusCode: 404, body: { code: 'TASK_NOT_FOUND' } },
    ]);
  });

  it('answers 409 for an ended chat, and 400 for an empty text or a seq that is no number', async () => {
    await chat.say('Old');
    const empty = await chat.edit({ seq: 1, body: { text: '   ' } });
    const unnumbered = await chat.edit({ seq: 'first' });
    await harness.world.tasks.finish({
      benchId: chat.benchId,
      taskId: chat.taskId,
      claimId: chat.claimId,
      outcome: 'done',
      now: new Date(),
    });

    expect([empty.statusCode, unnumbered.statusCode]).toEqual([400, 400]);
    expect(await chat.edit({ seq: 1 })).toMatchObject({
      statusCode: 409,
      body: { code: 'TASK_ALREADY_ENDED' },
    });
  });
});
