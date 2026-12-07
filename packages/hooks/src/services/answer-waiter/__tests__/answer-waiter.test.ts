import { mkdirSync, mkdtempSync } from 'node:fs';
import { rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AnswerFiles } from '#src/__tests__/support/answer-files/answer-files.js';
import { MailboxAnswerWaiter } from '#src/services/answer-waiter/answer-waiter.js';

let root: string;
let answers: AnswerFiles;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'dash-await-'));
  answers = new AnswerFiles(root);
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('MailboxAnswerWaiter answers', () => {
  it('at once when the file already exists, and leaves it in place', async () => {
    await answers.write('session-a');
    const waiter = new MailboxAnswerWaiter({
      mailboxRoot: root,
      sessionId: 'session-a',
    });

    const outcome = await waiter.wait({ questionId: AnswerFiles.QUESTION_ID });

    expect(outcome).toEqual({
      status: 'answered',
      file: answers.fileOf('session-a'),
      content: AnswerFiles.ANSWER,
    });
    await expect(stat(answers.fileOf('session-a'))).resolves.toBeDefined();
  });

  it('when the file appears later, through the watch', async () => {
    const waiter = new MailboxAnswerWaiter({
      mailboxRoot: root,
      sessionId: 'session-a',
      pollIntervalMs: 60_000,
    });

    const waiting = waiter.wait({
      questionId: AnswerFiles.QUESTION_ID,
      timeoutMs: 20_000,
    });
    await sleep(200);
    await answers.write('session-a');

    await expect(waiting).resolves.toMatchObject({ status: 'answered' });
  });

  it('by polling when the mailbox root does not exist yet', async () => {
    const missing = path.join(root, 'not-yet');
    const waiter = new MailboxAnswerWaiter({
      mailboxRoot: missing,
      sessionId: 'session-a',
      pollIntervalMs: 50,
    });

    const waiting = waiter.wait({
      questionId: AnswerFiles.QUESTION_ID,
      timeoutMs: 20_000,
    });
    await sleep(100);
    const file = new SessionMailbox({
      root: missing,
      sessionId: 'session-a',
    }).answerFile(AnswerFiles.QUESTION_ID);
    mkdirSync(path.dirname(file), { recursive: true });
    await writeFile(file, AnswerFiles.ANSWER);

    await expect(waiting).resolves.toMatchObject({ status: 'answered' });
  });

  it('from another session folder when no session is known', async () => {
    await answers.write('some-other-session');
    const waiter = new MailboxAnswerWaiter({ mailboxRoot: root });

    const outcome = await waiter.wait({ questionId: AnswerFiles.QUESTION_ID });

    expect(outcome).toMatchObject({
      status: 'answered',
      file: answers.fileOf('some-other-session'),
    });
  });
});

describe('MailboxAnswerWaiter stops', () => {
  it('when the timeout passes with no answer', async () => {
    const waiter = new MailboxAnswerWaiter({
      mailboxRoot: root,
      sessionId: 'session-a',
      pollIntervalMs: 20,
    });

    const outcome = await waiter.wait({
      questionId: AnswerFiles.QUESTION_ID,
      timeoutMs: 150,
    });

    expect(outcome).toEqual({ status: 'timed-out' });
  });

  it("without taking another session's answer when the calling session is known", async () => {
    await answers.write('some-other-session');
    const waiter = new MailboxAnswerWaiter({
      mailboxRoot: root,
      sessionId: 'session-a',
      pollIntervalMs: 20,
    });

    const outcome = await waiter.wait({
      questionId: AnswerFiles.QUESTION_ID,
      timeoutMs: 150,
    });

    expect(outcome).toEqual({ status: 'timed-out' });
  });

  it('when its signal is aborted', async () => {
    const waiter = new MailboxAnswerWaiter({
      mailboxRoot: root,
      sessionId: 'session-a',
    });
    const controller = new AbortController();

    const waiting = waiter.wait({
      questionId: AnswerFiles.QUESTION_ID,
      signal: controller.signal,
    });
    await sleep(100);
    controller.abort();

    await expect(waiting).resolves.toEqual({ status: 'cancelled' });
  });
});

describe('MailboxAnswerWaiter refusals', () => {
  it('as refused, with its issues, when the file refuses the question', async () => {
    const content = AnswerFiles.envelope({
      outcome: 'refused',
      answers: [],
      issues: [{ path: 'payload', message: 'No.' }],
    });
    await answers.write('session-a', content);
    const waiter = new MailboxAnswerWaiter({
      mailboxRoot: root,
      sessionId: 'session-a',
    });

    const outcome = await waiter.wait({ questionId: AnswerFiles.QUESTION_ID });

    expect(outcome).toEqual({
      status: 'refused',
      file: answers.fileOf('session-a'),
      content,
      issues: [{ path: 'payload', message: 'No.' }],
    });
  });
});
