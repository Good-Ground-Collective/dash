import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ChatEditHarness } from '#src/tasks/__tests__/support/chat/chat-edit-harness.ts';
import { ChatScenarios } from '#src/tasks/__tests__/support/chat/chat-scenarios.ts';
import { SessionOptionReports } from '#src/tasks/__tests__/support/chat/session-option-reports.ts';
import { HarnessPeople } from '#src/tasks/__tests__/support/people/harness-people.ts';
import { founding } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import type { SessionOptions } from '#src/tasks/contracts/session-options/session-options.ts';
import {
  sessionCommandsMax,
  sessionNameMax,
} from '#src/tasks/definitions/session-options/session-option-limits.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const transcriptSchema = z.object({
  entries: z.array(z.object({ deliveredAt: z.unknown() })),
});

const workspaceAudience = {
  kind: 'workspace',
  workspaceId: foundingWorkspaceId,
};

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
  it('shows deliveredAt on a line once the bench acknowledges it, and tells the workspace', async () => {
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
        audience: workspaceAudience,
        data: { taskId: chat.taskId, seqs: [1] },
      },
    ]);
  });
});

describe('PATCH /api/tasks/:taskId/messages/:seq', () => {
  it('answers the edited line, tells the workspace, and gives the bench the new text', async () => {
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
        audience: workspaceAudience,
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

  it('answers 404 for a line that is not one’s own, for none and for another workspace', async () => {
    await chat.say('Old');
    await chat.storeReply();
    const outsider = await HarnessPeople.outsider(harness);

    const answers = [
      await chat.edit({ seq: 2 }),
      await chat.edit({ seq: 9 }),
      await chat.edit({ seq: 1, cookie: outsider.cookie }),
    ];

    expect(answers).toMatchObject([
      { statusCode: 404, body: { code: 'TASK_MESSAGE_NOT_FOUND' } },
      { statusCode: 404, body: { code: 'TASK_MESSAGE_NOT_FOUND' } },
      { statusCode: 404, body: { code: 'TASK_NOT_FOUND' } },
    ]);
  });
});

describe('PATCH /api/tasks/:taskId/messages/:seq by another member', () => {
  it('answers a member 404 for someone else’s message, waiting or fetched, and changes nothing', async () => {
    await chat.say('Old');
    const colleague = { seq: 1, cookie: harness.otherCookie };
    const notTheirs = {
      statusCode: 404,
      body: { code: 'TASK_MESSAGE_NOT_FOUND' },
    };

    const waiting = await chat.edit(colleague);
    const served = await chat.fetch('all');
    const fetched = await chat.edit(colleague);

    expect([waiting, fetched]).toMatchObject([notTheirs, notTheirs]);
    expect(served).toMatchObject([{ text: 'Old' }]);
    expect((await chat.transcript()).body).toMatchObject({
      entries: [{ text: 'Old' }],
    });
    expect(harness.eventsOf('task.message-edited')).toEqual([]);
  });

  it('answers 409 to a member editing their own message once the starter left', async () => {
    await harness.request({
      method: 'POST',
      url: `/api/tasks/${chat.taskId}/messages`,
      payload: { text: 'Old' },
      cookie: harness.otherCookie,
    });
    harness.accounts.workspaces.removeMember({
      userId: harness.ownerId(),
      workspaceId: foundingWorkspaceId,
    });

    const answer = await chat.edit({ seq: 1, cookie: harness.otherCookie });

    expect(answer).toMatchObject({
      statusCode: 409,
      body: { code: 'TASK_STARTER_LEFT' },
    });
    expect(
      await harness.world.chatMessages.pending({
        workspaceId: foundingWorkspaceId,
        taskId: chat.taskId,
      }),
    ).toMatchObject([{ text: 'Old' }]);
  });

  it('answers 409 for an ended chat, and 400 for an empty text or a seq that is no number', async () => {
    await chat.say('Old');
    const empty = await chat.edit({ seq: 1, body: { text: '   ' } });
    const unnumbered = await chat.edit({ seq: 'first' });
    await harness.world.tasks.finish({
      workspaceId: foundingWorkspaceId,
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

const { REPORT: report } = SessionOptionReports;

/** A report stored for the held chat, and both routes that show what a chat offers. */
class SessionOptionCalls {
  static async reported(options: SessionOptions): Promise<string> {
    const { taskId, claimId } = chat;
    await harness.world.sessionOptions.store({
      ...founding,
      taskId,
      claimId,
      options,
      now: new Date(),
    });
    return taskId;
  }

  static async read(taskId: string, cookie = harness.cookie) {
    const get = (url: string) =>
      harness.request({ method: 'GET', url, cookie });
    return {
      chat: await get(`/api/tasks/${taskId}`),
      commands: await get(`/api/tasks/${taskId}/commands`),
    };
  }
}

describe('the session options a chat offers, read over HTTP', () => {
  it('answers the lists and current model of the chat’s own report', async () => {
    const taskId = await SessionOptionCalls.reported(report);

    const answer = await SessionOptionCalls.read(taskId);

    expect(answer.chat.body).toMatchObject({
      models: report.models,
      currentModel: report.currentModel,
    });
    expect(answer.commands).toEqual({
      statusCode: 200,
      body: { commands: report.commands },
    });
  });

  it('answers a chat with no report the lists of a comparable one, and no current model', async () => {
    await SessionOptionCalls.reported(report);
    const { taskId } = await ChatScenarios.held(harness, chat.benchId);

    const answer = await SessionOptionCalls.read(taskId);

    expect(answer.chat.body).toMatchObject({
      models: report.models,
      currentModel: null,
    });
    expect(answer.commands.body).toEqual({ commands: report.commands });
  });
});

describe('the session options a chat offers, read over HTTP at the edges', () => {
  it('answers 200 with empty lists when there is nothing to go on', async () => {
    const answer = await SessionOptionCalls.read(chat.taskId);

    expect(answer.chat.statusCode).toBe(200);
    expect(answer.chat.body).toMatchObject({ models: [], currentModel: null });
    expect(answer.commands).toEqual({
      statusCode: 200,
      body: { commands: [] },
    });
  });

  it('serves a stored report that is over the limits of a new one', async () => {
    const name = 'a'.repeat(sessionNameMax + 1);
    const models = [{ id: '***', name, effortLevels: ['\u0000'] }];
    const commands = Array.from(
      { length: sessionCommandsMax + 1 },
      () => SessionOptionReports.COMMAND,
    );
    const taskId = await SessionOptionCalls.reported({
      models,
      commands,
      currentModel: name,
    });

    const answer = await SessionOptionCalls.read(taskId);

    expect(answer.chat.statusCode).toBe(200);
    expect(answer.chat.body).toMatchObject({ models, currentModel: name });
    expect(answer.commands).toEqual({ statusCode: 200, body: { commands } });
  });

  it('answers 404 for another workspace’s chat', async () => {
    const { cookie: outsiderCookie } = await HarnessPeople.outsider(harness);
    const taskId = await SessionOptionCalls.reported(report);

    const answer = await SessionOptionCalls.read(taskId, outsiderCookie);

    expect([answer.chat, answer.commands]).toMatchObject([
      { statusCode: 404, body: { code: 'TASK_NOT_FOUND' } },
      { statusCode: 404, body: { code: 'TASK_NOT_FOUND' } },
    ]);
  });
});
