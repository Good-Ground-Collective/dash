import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { BenchChatSettingsCases } from '#src/tasks/__tests__/support/cases/chat-settings/bench-chat-settings-cases.ts';
import { TranscriptLines } from '#src/tasks/__tests__/support/chat/transcript-lines.ts';
import {
  BenchTasksHarness,
  type PairedBench,
} from '#src/tasks/__tests__/support/bench/bench-tasks-harness.ts';
import { founding } from '#src/tasks/__tests__/support/task-fixtures.ts';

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

class StoredLines {
  static of(taskId: string) {
    return harness.world.transcript.page({
      ...founding,
      taskId,
      afterSeq: 0,
      limit: 10,
    });
  }
}

describe('GET …/messages and POST …/messages/ack', () => {
  it('returns the pending messages in order with their ids, until the bench names them', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });
    await harness.chat.say({ taskId: task.id, text: 'One' });
    await harness.chat.say({ taskId: task.id, text: 'Two' });

    const first = await harness.chat.messages({
      bench: desk,
      taskId: task.id,
      claimId,
    });
    const second = await harness.chat.messages({
      bench: desk,
      taskId: task.id,
      claimId,
    });

    expect(first.statusCode).toBe(200);
    expect(first.body).toMatchObject({
      messages: [
        { text: 'One', seq: 1 },
        { text: 'Two', seq: 2 },
      ],
      interrupt: false,
    });
    expect(second.body).toEqual(first.body);

    const [firstId] = await harness.chat.pendingMessageIds({
      bench: desk,
      taskId: task.id,
      claimId,
    });
    const ack = await harness.chat.acknowledge({
      bench: desk,
      taskId: task.id,
      claimId,
      messageIds: [firstId ?? ''],
    });
    const after = await harness.chat.messages({
      bench: desk,
      taskId: task.id,
      claimId,
    });

    expect(ack.statusCode).toBe(204);
    expect(after.body).toMatchObject({ messages: [{ text: 'Two' }] });
  });
});

describe('GET …/messages interrupt', () => {
  it('returns the interrupt once', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });
    await harness.world.chatTasks.requestInterrupt({
      workspaceId: task.workspaceId,
      taskId: task.id,
      now: new Date(),
    });

    const first = await harness.chat.messages({
      bench: desk,
      taskId: task.id,
      claimId,
    });
    const second = await harness.chat.messages({
      bench: desk,
      taskId: task.id,
      claimId,
    });

    expect(first.body).toMatchObject({ interrupt: true });
    expect(second.body).toMatchObject({ interrupt: false });
  });
});

describe('POST …/transcript', () => {
  it('stores the lines once by seq and tells the workspace with ids only', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });
    const entries = [
      TranscriptLines.agent(1),
      TranscriptLines.tool(2, '{"path":"a"}', 'Read'),
    ];

    const first = await harness.chat.storeEntries({
      bench: desk,
      taskId: task.id,
      claimId,
      entries,
    });
    const again = await harness.chat.storeEntries({
      bench: desk,
      taskId: task.id,
      claimId,
      entries,
    });

    expect([first.statusCode, again.statusCode]).toEqual([204, 204]);
    const lines = await StoredLines.of(task.id);
    expect(lines).toMatchObject([
      { seq: 1, role: 'agent' },
      { seq: 2, role: 'tool', toolName: 'Read' },
    ]);
    const events = harness.published.filter(
      (event) => event.type === 'task.transcript-updated',
    );
    expect(events).toEqual([
      {
        type: 'task.transcript-updated',
        audience: harness.workspaceAudience,
        data: { taskId: task.id, threadId: task.threadId, seq: 2 },
      },
    ]);
  });
});

describe('POST …/transcript after the owner spoke', () => {
  it('keeps a bench line that carries the number of an owner line, and tells the workspace of the last stored seq', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });
    await harness.chat.say({ taskId: task.id, text: 'Question' });
    const reply = [TranscriptLines.agent(1, 'Answer')];

    const first = await harness.chat.storeEntries({
      bench: desk,
      taskId: task.id,
      claimId,
      entries: reply,
    });
    const again = await harness.chat.storeEntries({
      bench: desk,
      taskId: task.id,
      claimId,
      entries: reply,
    });

    expect([first.statusCode, again.statusCode]).toEqual([204, 204]);
    const ownerPage = await StoredLines.of(task.id);
    expect(
      ownerPage.map((entry) => [entry.seq, entry.role, entry.text]),
    ).toEqual([
      [1, 'owner', 'Question'],
      [2, 'agent', 'Answer'],
    ]);
    expect(
      harness.published.filter(
        (event) => event.type === 'task.transcript-updated',
      ),
    ).toEqual([
      {
        type: 'task.transcript-updated',
        audience: harness.workspaceAudience,
        data: { taskId: task.id, threadId: task.threadId, seq: 2 },
      },
    ]);
  });
});

describe('POST …/transcript caps', () => {
  it('refuses text over 64 KiB and tool input over 16 KiB, and stores nothing', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });

    const longText = await harness.chat.storeEntries({
      bench: desk,
      taskId: task.id,
      claimId,
      entries: [TranscriptLines.agent(1, 'x'.repeat(65_537))],
    });
    const longInput = await harness.chat.storeEntries({
      bench: desk,
      taskId: task.id,
      claimId,
      entries: [TranscriptLines.tool(2, 'x'.repeat(16_385))],
    });
    const atTheCap = await harness.chat.storeEntries({
      bench: desk,
      taskId: task.id,
      claimId,
      entries: [
        TranscriptLines.agent(3, 'x'.repeat(65_536)),
        TranscriptLines.tool(4, 'x'.repeat(16_384)),
      ],
    });

    expect([longText.statusCode, longInput.statusCode]).toEqual([400, 400]);
    expect(atTheCap.statusCode).toBe(204);
    expect((await StoredLines.of(task.id)).map((entry) => entry.seq)).toEqual([
      1, 2,
    ]);
  });
});

describe('POST …/deltas', () => {
  it('publishes the text to the workspace, stores nothing and does not renew the lease', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });
    const before = await harness.stored(task.id);

    const answer = await harness.chat.delta({
      bench: desk,
      taskId: task.id,
      claimId,
      text: 'Looking at the',
    });

    expect(answer.statusCode).toBe(204);
    expect(
      harness.published.filter((event) => event.type === 'task.text-delta'),
    ).toEqual([
      {
        type: 'task.text-delta',
        audience: harness.workspaceAudience,
        data: {
          taskId: task.id,
          threadId: task.threadId,
          text: 'Looking at the',
        },
      },
    ]);
    expect(await harness.stored(task.id)).toEqual(before);
    expect(await StoredLines.of(task.id)).toEqual([]);
  });
});

describe('the chat routes of a bench that does not hold the chat', () => {
  it('answers 409 TASK_LEASE_LOST to a stale claim id, on every route', async () => {
    const { task } = await harness.chat.claimed({ bench: desk });

    const statuses = await harness.chat.statusesOfEveryRoute({
      bench: desk,
      taskId: task.id,
      claimId: crypto.randomUUID(),
    });

    expect(statuses).toEqual([409, 409, 409, 409, 409]);
    expect(
      await harness.chat.delta({
        bench: desk,
        taskId: task.id,
        claimId: crypto.randomUUID(),
        text: 'Hello',
      }),
    ).toMatchObject({ body: { code: 'TASK_LEASE_LOST' } });
  });
});

describe('the chat routes of a bench that lost the chat or never held it', () => {
  it('answers 409 once the task ended, and 403 to another bench’s key', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });

    const other = await harness.chat.statusesOfEveryRoute({
      taskId: task.id,
      claimId,
      bench: spare,
      benchId: desk.principalId,
    });
    await harness.result({ bench: desk, taskId: task.id, claimId });
    const ended = await harness.chat.statusesOfEveryRoute({
      bench: desk,
      taskId: task.id,
      claimId,
    });

    expect(other).toEqual([403, 403, 403, 403, 403]);
    expect(ended).toEqual([409, 409, 409, 409, 409]);
  });

  it('answers 409 TASK_NOT_CHAT for a research task the bench holds', async () => {
    const { task, claimId } = await harness.claimed({ bench: desk });

    const answer = await harness.chat.messages({
      bench: desk,
      taskId: task.id,
      claimId,
    });

    expect(answer).toMatchObject({
      statusCode: 409,
      body: { code: 'TASK_NOT_CHAT' },
    });
  });

  it('answers 401 API_KEY_MISSING without a key', async () => {
    const { task, claimId } = await harness.chat.claimed({ bench: desk });

    const answer = await harness.chat.messages({
      bench: desk,
      taskId: task.id,
      claimId,
      headers: {},
    });

    expect(answer).toMatchObject({
      statusCode: 401,
      body: { code: 'API_KEY_MISSING' },
    });
  });
});

BenchChatSettingsCases.define(() => ({ harness, desk }));
