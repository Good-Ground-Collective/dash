import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { agentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import { MailboxQuestionRefusals } from '#src/services/question-refusals/question-refusals.js';

const questionId = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c55';
const sessionId = 'session-a';
const issues = [
  {
    path: 'payload.artifacts.0.artifactId',
    message: 'Not an artifact this key made.',
  },
];

let state: ScratchState;
let refusals: MailboxQuestionRefusals;
let mailbox: SessionMailbox;

beforeEach(() => {
  state = new ScratchState();
  refusals = new MailboxQuestionRefusals({
    mailboxRoot: state.config.mailboxRoot,
  });
  mailbox = new SessionMailbox({ root: state.config.mailboxRoot, sessionId });
});

afterEach(async () => {
  await state.remove();
});

interface RefusalEnvelope {
  kind: string;
  id: string;
  payload: { sessionId?: string };
}

class RefusalFixture {
  static readonly QUESTION: RefusalEnvelope = {
    kind: 'agent.question',
    id: questionId,
    payload: { sessionId },
  };

  static refuse(
    envelope: RefusalEnvelope,
    given: { reason: string; issues: { path: string; message: string }[] } = {
      reason: 'malformed',
      issues,
    },
  ): Promise<void> {
    return refusals.refuse({
      file: path.join(mailbox.outboxDirectory, `${questionId}.json`),
      envelope,
      ...given,
    });
  }

  static async written() {
    const text = await readFile(mailbox.answerFile(questionId), 'utf8');
    return agentAnswer.schema.parse(JSON.parse(text)).payload;
  }
}

describe('MailboxQuestionRefusals', () => {
  it('writes a refused agent.answer to the answer file of the session the outbox file is in', async () => {
    await RefusalFixture.refuse(RefusalFixture.QUESTION);

    expect(await RefusalFixture.written()).toMatchObject({
      questionId,
      sessionId,
      outcome: 'refused',
      answeredIn: 'dash',
      answers: [],
      issues,
    });
  });

  it('carries the reason code as the one issue when Dash named none', async () => {
    await RefusalFixture.refuse(RefusalFixture.QUESTION, {
      reason: 'unknown-kind',
      issues: [],
    });

    expect((await RefusalFixture.written()).issues).toEqual([
      { path: '', message: 'unknown-kind' },
    ]);
  });

  it('leaves an answer that is already there', async () => {
    await mkdir(mailbox.inboxDirectory, { recursive: true });
    await writeFile(mailbox.answerFile(questionId), 'answered');

    await RefusalFixture.refuse(RefusalFixture.QUESTION);

    expect(await readFile(mailbox.answerFile(questionId), 'utf8')).toBe(
      'answered',
    );
  });

  it('keeps the issues within the answer schema limits', async () => {
    await RefusalFixture.refuse(RefusalFixture.QUESTION, {
      reason: 'malformed',
      issues: Array.from({ length: 60 }, () => ({
        path: 'p'.repeat(600),
        message: 'm'.repeat(600),
      })),
    });

    const written = await RefusalFixture.written();
    expect(written.issues).toHaveLength(50);
    expect(written.issues?.[0]?.path).toHaveLength(500);
    expect(written.issues?.[0]?.message).toHaveLength(500);
  });
});

describe('MailboxQuestionRefusals for an envelope that is not a refusable question', () => {
  it('writes nothing for id-in-use, which another key holding the id can cause while the question is open', async () => {
    await RefusalFixture.refuse(RefusalFixture.QUESTION, {
      reason: 'id-in-use',
      issues: [],
    });

    expect(await TestRelay.exists(mailbox.answerFile(questionId))).toBe(false);
  });

  it.each([
    [
      'an envelope of another kind',
      { ...RefusalFixture.QUESTION, kind: 'agent.artifact' },
    ],
    [
      'a question whose id is not a UUID',
      { ...RefusalFixture.QUESTION, id: 'q-1' },
    ],
    ['a question with no session', { ...RefusalFixture.QUESTION, payload: {} }],
    [
      'a question whose session id an agent.answer cannot carry',
      { ...RefusalFixture.QUESTION, payload: { sessionId: 's'.repeat(257) } },
    ],
  ])('writes nothing for %s', async (_name, envelope) => {
    await RefusalFixture.refuse(envelope);

    expect(await TestRelay.exists(mailbox.answerFile(questionId))).toBe(false);
  });
});
