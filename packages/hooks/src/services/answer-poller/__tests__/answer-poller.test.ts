import {
  chmod,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AnswerFiles } from '#src/__tests__/support/answer-files/answer-files.js';
import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import { MissionControlRefusedKeyError } from '#src/errors.js';
import { MailboxAnswerPoller } from '#src/services/answer-poller/answer-poller.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';
import { FileOpenQuestions } from '#src/services/open-questions/open-questions.js';

let state: ScratchState;
let ingest: FakeIngest;
let openQuestions: FileOpenQuestions;

beforeEach(async () => {
  state = new ScratchState();
  ingest = await FakeIngest.start();
  openQuestions = new FileOpenQuestions({
    filePath: state.config.openQuestionsPath,
  });
  openQuestions.noteDelivered({
    kind: 'agent.question',
    id: PollerFixture.QUESTION,
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await ingest.stop();
  await state.remove();
});

interface StoredQuestions {
  questionIds: string[];
  pendingAckIds: string[];
  openedAtMs: Record<string, number>;
}

class PollerFixture {
  static readonly QUESTION = AnswerFiles.QUESTION_ID;
  static readonly OTHER_QUESTION = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c99';
  static readonly SESSION = 'session-a';

  static async stored(): Promise<StoredQuestions> {
    return JSON.parse(await readFile(state.config.openQuestionsPath, 'utf8'));
  }

  static loseNextAck(reason: string): void {
    vi.spyOn(MissionControlMailbox.prototype, 'ackInbox').mockRejectedValueOnce(
      new Error(reason),
    );
  }

  static poller(
    questions: FileOpenQuestions = openQuestions,
  ): MailboxAnswerPoller {
    return new MailboxAnswerPoller({
      config: state.config,
      mailbox: new MissionControlMailbox({
        config: state.relayConfig(ingest.url),
      }),
      openQuestions: questions,
      log: new FileHookLog({ logPath: state.config.relayLogPath }),
    });
  }

  static answer(questionId: string = PollerFixture.QUESTION): object {
    return JSON.parse(AnswerFiles.envelope({ questionId }));
  }
}

describe('MailboxAnswerPoller writing', () => {
  it('reports nothing handled when no answer is waiting', async () => {
    expect(await PollerFixture.poller().pollOnce()).toBe(false);

    expect(ingest.inboxRoute.ackBatches).toEqual([]);
  });

  it('writes the answer under its question id with mode 0600 and no temporary file left, then acknowledges it', async () => {
    const mailbox = await state.createSession(PollerFixture.SESSION);
    ingest.inboxRoute.answers = [PollerFixture.answer()];

    expect(await PollerFixture.poller().pollOnce()).toBe(true);

    const file = mailbox.answerFile(PollerFixture.QUESTION);
    expect(await readFile(file, 'utf8')).toBe(AnswerFiles.ANSWER);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await readdir(mailbox.inboxDirectory)).toEqual([
      `${PollerFixture.QUESTION}.answer.json`,
    ]);
    expect(ingest.inboxRoute.ackBatches).toEqual([[PollerFixture.QUESTION]]);
    expect(openQuestions.size).toBe(0);
  });

  it('does not acknowledge an answer whose file could not be written, and writes it on a later poll', async () => {
    const mailbox = await state.createSession(PollerFixture.SESSION);
    await writeFile(mailbox.inboxDirectory, 'not a directory');
    ingest.inboxRoute.answers = [PollerFixture.answer()];

    await PollerFixture.poller().pollOnce();

    expect(ingest.inboxRoute.ackBatches).toEqual([]);
    expect(openQuestions.size).toBe(1);

    await rm(mailbox.inboxDirectory);
    await PollerFixture.poller().pollOnce();

    expect(
      await TestRelay.exists(mailbox.answerFile(PollerFixture.QUESTION)),
    ).toBe(true);
    expect(ingest.inboxRoute.ackBatches).toEqual([[PollerFixture.QUESTION]]);
  });
});

describe('MailboxAnswerPoller redelivery', () => {
  it('writes the same file again when the answer is handed over after a crash between write and acknowledgement', async () => {
    const mailbox = await state.createSession(PollerFixture.SESSION);
    ingest.inboxRoute.answers = [PollerFixture.answer()];
    await PollerFixture.poller().pollOnce();
    const written = await readFile(
      mailbox.answerFile(PollerFixture.QUESTION),
      'utf8',
    );
    ingest.inboxRoute.acked.length = 0;
    await rm(mailbox.answerFile(PollerFixture.QUESTION));

    await PollerFixture.poller().pollOnce();

    expect(
      await readFile(mailbox.answerFile(PollerFixture.QUESTION), 'utf8'),
    ).toBe(written);
    expect(ingest.inboxRoute.ackBatches).toEqual([
      [PollerFixture.QUESTION],
      [PollerFixture.QUESTION],
    ]);
  });

  it('leaves an answer already in the inbox alone and still acknowledges it', async () => {
    const mailbox = await state.createSession(PollerFixture.SESSION);
    await mkdir(mailbox.inboxDirectory, { recursive: true });
    await writeFile(
      mailbox.answerFile(PollerFixture.QUESTION),
      'written earlier',
    );
    ingest.inboxRoute.answers = [PollerFixture.answer()];

    await PollerFixture.poller().pollOnce();

    expect(
      await readFile(mailbox.answerFile(PollerFixture.QUESTION), 'utf8'),
    ).toBe('written earlier');
    expect(ingest.inboxRoute.ackBatches).toEqual([[PollerFixture.QUESTION]]);
  });
});

describe('MailboxAnswerPoller answers it cannot deliver', () => {
  it('acknowledges and logs an answer whose session folder is gone, writing nothing', async () => {
    ingest.inboxRoute.answers = [PollerFixture.answer()];

    await PollerFixture.poller().pollOnce();

    expect(await TestRelay.exists(state.config.mailboxRoot)).toBe(false);
    expect(ingest.inboxRoute.ackBatches).toEqual([[PollerFixture.QUESTION]]);
    expect(openQuestions.size).toBe(0);
    expect(await state.relayLog()).toContain('InboxSessionGoneError');
  });

  it('logs an invalid answer, acknowledges it when it names its question, and handles the valid ones around it', async () => {
    const mailbox = await state.createSession(PollerFixture.SESSION);
    ingest.inboxRoute.answers = [
      {
        kind: 'agent.answer',
        payload: { questionId: PollerFixture.QUESTION, outcome: 'maybe' },
      },
      PollerFixture.answer(PollerFixture.OTHER_QUESTION),
    ];

    await PollerFixture.poller().pollOnce();

    expect(ingest.inboxRoute.ackBatches).toEqual([
      [PollerFixture.QUESTION, PollerFixture.OTHER_QUESTION],
    ]);
    expect(await readdir(mailbox.inboxDirectory)).toEqual([
      `${PollerFixture.OTHER_QUESTION}.answer.json`,
    ]);
    expect(await state.relayLog()).toContain('InvalidInboxItemError');
  });

  it('only logs an invalid answer that names no question, since it cannot be acknowledged', async () => {
    ingest.inboxRoute.answers = [{ payload: {} }];

    expect(await PollerFixture.poller().pollOnce()).toBe(true);

    expect(ingest.inboxRoute.ackBatches).toEqual([]);
    expect(await state.relayLog()).toContain('InvalidInboxItemError');
  });

  it('throws the refused-key error on a 403', async () => {
    ingest.mode = 'refuse';
    ingest.refusalStatus = 403;

    await expect(PollerFixture.poller().pollOnce()).rejects.toBeInstanceOf(
      MissionControlRefusedKeyError,
    );
  });
});

describe.skipIf(process.getuid?.() === 0)(
  'MailboxAnswerPoller a folder that cannot be checked',
  () => {
    const locked = async (directory: string, check: () => Promise<void>) => {
      await chmod(directory, 0o000);
      try {
        await PollerFixture.poller().pollOnce();
        await check();
      } finally {
        await chmod(directory, 0o755);
      }
    };

    it('leaves the answer unacknowledged when the session folder cannot be checked, and delivers it once the error clears', async () => {
      const mailbox = await state.createSession(PollerFixture.SESSION);
      ingest.inboxRoute.answers = [PollerFixture.answer()];

      await locked(state.config.mailboxRoot, async () => {
        expect(ingest.inboxRoute.ackBatches).toEqual([]);
        expect(openQuestions.size).toBe(1);
        expect(openQuestions.pendingAckSize).toBe(0);
        expect(await state.relayLog()).toContain('EACCES');
        expect(await state.relayLog()).not.toContain('InboxSessionGoneError');
      });
      expect(await readdir(mailbox.sessionDirectory)).not.toContain('inbox');

      await PollerFixture.poller().pollOnce();

      expect(
        await readFile(mailbox.answerFile(PollerFixture.QUESTION), 'utf8'),
      ).toBe(AnswerFiles.ANSWER);
      expect(ingest.inboxRoute.ackBatches).toEqual([[PollerFixture.QUESTION]]);
    });

    it('treats an existing-answer check that fails as a write failure, not as absent', async () => {
      const mailbox = await state.createSession(PollerFixture.SESSION);
      await mkdir(mailbox.inboxDirectory, { recursive: true });
      ingest.inboxRoute.answers = [PollerFixture.answer()];

      await locked(mailbox.inboxDirectory, async () => {
        expect(ingest.inboxRoute.ackBatches).toEqual([]);
        expect(openQuestions.size).toBe(1);
        expect(await state.relayLog()).toContain('EACCES');
      });

      await PollerFixture.poller().pollOnce();

      expect(ingest.inboxRoute.ackBatches).toEqual([[PollerFixture.QUESTION]]);
    });
  },
);

describe('MailboxAnswerPoller a lost acknowledgement', () => {
  it('saves the id as pending before acknowledging, then repeats a lost acknowledgement without any answer to fetch', async () => {
    const mailbox = await state.createSession(PollerFixture.SESSION);
    ingest.inboxRoute.answers = [PollerFixture.answer()];
    PollerFixture.loseNextAck('reply lost');

    await expect(PollerFixture.poller().pollOnce()).rejects.toThrow(
      'reply lost',
    );

    expect(
      await TestRelay.exists(mailbox.answerFile(PollerFixture.QUESTION)),
    ).toBe(true);
    expect(await PollerFixture.stored()).toEqual({
      questionIds: [],
      pendingAckIds: [PollerFixture.QUESTION],
      openedAtMs: {},
    });
    ingest.inboxRoute.answers = [];
    ingest.inboxRoute.acked.push(PollerFixture.QUESTION);

    expect(await PollerFixture.poller().pollOnce()).toBe(true);

    expect(ingest.inboxRoute.ackBatches).toEqual([[PollerFixture.QUESTION]]);
    expect(openQuestions.size + openQuestions.pendingAckSize).toBe(0);
    expect(await PollerFixture.stored()).toEqual({
      questionIds: [],
      pendingAckIds: [],
      openedAtMs: {},
    });
  });
});

describe('MailboxAnswerPoller owed acknowledgements', () => {
  it('acknowledges after a restart what was pending when the relay died between the save and the acknowledgement', async () => {
    await state.createSession(PollerFixture.SESSION);
    ingest.inboxRoute.answers = [PollerFixture.answer()];
    PollerFixture.loseNextAck('killed');
    await expect(PollerFixture.poller().pollOnce()).rejects.toThrow('killed');
    ingest.inboxRoute.answers = [];
    const restarted = new FileOpenQuestions({
      filePath: state.config.openQuestionsPath,
    });
    await restarted.load();
    expect(restarted.pendingAckIds).toEqual([PollerFixture.QUESTION]);

    expect(await PollerFixture.poller(restarted).pollOnce()).toBe(true);

    expect(ingest.inboxRoute.acked).toEqual([PollerFixture.QUESTION]);
    expect(restarted.pendingAckSize).toBe(0);
  });

  it('acknowledges what is owed even when fetching the answers fails', async () => {
    openQuestions.moveToPendingAck(PollerFixture.QUESTION);
    vi.spyOn(MissionControlMailbox.prototype, 'fetchInbox').mockRejectedValue(
      new Error('fetch down'),
    );

    await expect(PollerFixture.poller().pollOnce()).rejects.toThrow(
      'fetch down',
    );

    expect(ingest.inboxRoute.acked).toEqual([PollerFixture.QUESTION]);
    expect(openQuestions.pendingAckSize).toBe(0);
  });

  it('sends owed acknowledgements 100 at a time', async () => {
    const ids = Array.from(
      { length: 101 },
      (_, index) =>
        `0198f3c2-7d5e-7a41-9b0c-${String(index).padStart(12, '0')}`,
    );
    ids.forEach((id) => openQuestions.moveToPendingAck(id));

    await PollerFixture.poller().pollOnce();

    expect(ingest.inboxRoute.ackBatches.map((batch) => batch.length)).toEqual([
      100, 1,
    ]);
    expect(openQuestions.pendingAckSize).toBe(0);
  });
});
