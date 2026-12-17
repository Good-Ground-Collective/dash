import { readFile, stat } from 'node:fs/promises';

import { agentQuestion } from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { MailboxQuestionPublisher } from '#src/services/question-publisher/question-publisher.js';

const payload = {
  sessionId: 'session-a',
  harness: 'claude-code',
  context: 'Choosing the settings layout.',
  blocking: true,
  questions: [
    {
      question: 'Which layout?',
      header: 'Layout',
      options: [{ label: 'Tabs' }, { label: 'Sidebar' }],
    },
  ],
};

const now = new Date('2026-12-17T10:00:00.000Z');

let state: ScratchState;
let mailbox: SessionMailbox;
let publisher: MailboxQuestionPublisher;

beforeEach(() => {
  state = new ScratchState();
  mailbox = new SessionMailbox({
    root: state.config.mailboxRoot,
    sessionId: payload.sessionId,
  });
  publisher = new MailboxQuestionPublisher();
});

afterEach(async () => {
  await state.remove();
});

describe('MailboxQuestionPublisher', () => {
  it('writes the envelope to the outbox under its own ID and returns it', async () => {
    const published = await publisher.publish({ mailbox, payload, now });

    expect(published).toEqual({
      schemaVersion: agentQuestion.version,
      kind: 'agent.question',
      id: published.id,
      emittedAt: '2026-12-17T10:00:00.000Z',
      payload: {
        ...payload,
        questions: [{ ...payload.questions[0], multiSelect: false }],
      },
    });
    expect(
      JSON.parse(await readFile(mailbox.outboxFile(published.id), 'utf8')),
    ).toEqual(published);
  });

  it('creates the outbox readable by its owner only', async () => {
    await publisher.publish({ mailbox, payload, now });

    const { mode } = await stat(mailbox.outboxDirectory);

    expect(mode & 0o777).toBe(0o700);
  });

  it('gives a question published later an ID that sorts after the earlier one', async () => {
    const first = await publisher.publish({ mailbox, payload, now });
    const second = await publisher.publish({
      mailbox,
      payload,
      now: new Date(now.getTime() + 1),
    });

    expect(first.id < second.id).toBe(true);
  });

  it('writes nothing when the payload is not an agent.question', async () => {
    await expect(
      publisher.publish({
        mailbox,
        payload: { ...payload, questions: [] },
        now,
      }),
    ).rejects.toThrow();

    await expect(stat(mailbox.outboxDirectory)).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });
});
