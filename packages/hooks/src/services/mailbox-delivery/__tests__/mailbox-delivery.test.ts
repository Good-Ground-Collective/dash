import { chmod, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { validateRefusedNote } from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ArtifactDelivery } from '#src/__tests__/support/artifact-delivery/artifact-delivery.js';
import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { MailboxDelivery } from '#src/services/mailbox-delivery/mailbox-delivery.js';
import { FileOpenQuestions } from '#src/services/open-questions/open-questions.js';
import { MailboxArtifactRefusals } from '#src/services/artifact-refusals/artifact-refusals.js';
import { MailboxQuestionRefusals } from '#src/services/question-refusals/question-refusals.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';

let state: ScratchState;
let ingest: FakeIngest;

beforeEach(async () => {
  state = new ScratchState();
  ingest = await FakeIngest.start();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await ingest.stop();
  await state.remove();
});

class DeliveryFixture {
  static delivery(
    openQuestions = new FileOpenQuestions({
      filePath: state.config.openQuestionsPath,
    }),
  ): MailboxDelivery {
    return new MailboxDelivery({
      config: state.config,
      mailbox: new MissionControlMailbox({
        config: state.relayConfig(ingest.url),
      }),
      log: new FileHookLog({ logPath: state.config.relayLogPath }),
      openQuestions,
      uploader: ArtifactDelivery.uploader(state, ingest),
    });
  }
}

describe('MailboxDelivery', () => {
  it('posts every session’s envelopes and deletes each file once it is created', async () => {
    const first = await state.writeEnvelope('session-aaa', 'q-1');
    const second = await state.writeEnvelope('session-bbb', 'q-2');

    expect(await DeliveryFixture.delivery().deliverAll()).toBe(true);

    expect(ingest.mailboxIds).toEqual(['q-1', 'q-2']);
    expect(await TestRelay.exists(first)).toBe(false);
    expect(await TestRelay.exists(second)).toBe(false);
    expect(await DeliveryFixture.delivery().deliverAll()).toBe(false);
  });

  it('deletes a file Mission Control already stored', async () => {
    await state.writeEnvelope('session-aaa', 'q-1');
    await DeliveryFixture.delivery().deliverAll();
    const again = await state.writeEnvelope('session-aaa', 'q-1');

    await DeliveryFixture.delivery().deliverAll();

    expect(ingest.mailboxIds).toEqual(['q-1', 'q-1']);
    expect(await TestRelay.exists(again)).toBe(false);
  });

  it('logs the reason for an invalid envelope, then deletes its file and the rest still go', async () => {
    ingest.invalidMailboxIds.set('q-bad', 'unknown-kind');
    const bad = await state.writeEnvelope('session-aaa', 'q-bad');
    const good = await state.writeEnvelope('session-aaa', 'q-good');

    await DeliveryFixture.delivery().deliverAll();

    expect(await TestRelay.exists(bad)).toBe(false);
    expect(await TestRelay.exists(good)).toBe(false);
    const log = await state.relayLog();
    expect(log).toContain('MailboxEnvelopeRejectedError');
    expect(log).toContain('unknown-kind');
    expect(log).toContain(bad);
  });
});

describe('MailboxDelivery batching and bad files', () => {
  it('sends at most 100 envelopes a request', async () => {
    for (let index = 0; index < 120; index += 1) {
      await state.writeEnvelope(
        'session-aaa',
        `q-${String(index).padStart(3, '0')}`,
      );
    }

    await DeliveryFixture.delivery().deliverAll();

    expect(ingest.mailboxBatchSizes).toEqual([100, 20]);
    expect(await DeliveryFixture.delivery().hasUndelivered()).toBe(false);
  });

  it('ignores dot-files and files that do not end in .json', async () => {
    const hidden = await state.writeEnvelope('session-aaa', '.q-hidden');
    const other = path.join(path.dirname(hidden), 'notes.txt');
    await state.writeEnvelope('session-aaa', 'q-1');
    await writeFile(other, 'x');

    await DeliveryFixture.delivery().deliverAll();

    expect(ingest.mailboxIds).toEqual(['q-1']);
    expect(await TestRelay.exists(hidden)).toBe(true);
    expect(await TestRelay.exists(other)).toBe(true);
  });

  it('renames a file that is not JSON to a .bad dot-file, logs it and never sends it', async () => {
    const broken = await state.writeEnvelope(
      'session-aaa',
      'q-broken',
      '{nope',
    );

    expect(await DeliveryFixture.delivery().deliverAll()).toBe(true);

    expect(ingest.requests).toBe(0);
    expect(await TestRelay.exists(broken)).toBe(false);
    expect(await readdir(path.dirname(broken))).toEqual(['.q-broken.json.bad']);
    expect(await state.relayLog()).toContain('UnreadableMailboxFileError');
    expect(await DeliveryFixture.delivery().hasUndelivered()).toBe(false);
  });
});

describe('MailboxDelivery unreadable entries', () => {
  it('sets aside a directory named like an envelope and logs the read failure', async () => {
    const sibling = await state.writeEnvelope('session-aaa', 'q-1');
    await mkdir(path.join(path.dirname(sibling), 'q.json'));

    expect(await DeliveryFixture.delivery().deliverAll()).toBe(true);

    expect(await readdir(path.dirname(sibling))).toEqual(['.q.json.bad']);
    expect(ingest.mailboxIds).toEqual(['q-1']);
    expect(await state.relayLog()).toContain('could not be read');
  });

  it.skipIf(process.getuid?.() === 0)(
    'logs once and stops counting a file it cannot rename',
    async () => {
      const file = await state.writeEnvelope('session-aaa', 'q-1', '{nope');
      const delivery = DeliveryFixture.delivery();
      await chmod(path.dirname(file), 0o500);
      try {
        expect(await delivery.deliverAll()).toBe(false);
        expect(await delivery.hasUndelivered()).toBe(false);
        expect(await delivery.deliverAll()).toBe(false);
      } finally {
        await chmod(path.dirname(file), 0o700);
      }

      expect(await TestRelay.exists(file)).toBe(true);
      const log = await state.relayLog();
      expect(log.match(/UnreadableMailboxFileError/g)).toHaveLength(1);
    },
  );
});

describe('MailboxDelivery when Mission Control cannot answer', () => {
  it('keeps every file when Mission Control answers 5xx', async () => {
    ingest.mailboxStatus = 503;
    const file = await state.writeEnvelope('session-aaa', 'q-1');

    await expect(DeliveryFixture.delivery().deliverAll()).rejects.toThrow(
      /Mission Control could not take heartbeats/,
    );

    expect(await TestRelay.exists(file)).toBe(true);
    expect(await DeliveryFixture.delivery().hasUndelivered()).toBe(true);
  });

  it('keeps every file when Mission Control is unreachable', async () => {
    const file = await state.writeEnvelope('session-aaa', 'q-1');
    await ingest.stop();

    await expect(DeliveryFixture.delivery().deliverAll()).rejects.toThrow(
      /Mission Control could not take/,
    );

    expect(await TestRelay.exists(file)).toBe(true);
    await ingest.restart();
  });

  it('throws the refused-key error on 401 and keeps the file', async () => {
    ingest.mode = 'refuse';
    const file = await state.writeEnvelope('session-aaa', 'q-1');

    await expect(DeliveryFixture.delivery().deliverAll()).rejects.toThrow(
      /answered 401 to the relay's API key/,
    );

    expect(await TestRelay.exists(file)).toBe(true);
  });
});

describe('MailboxDelivery when an envelope is too large for Mission Control', () => {
  const oversized = JSON.stringify({
    kind: 'agent.question',
    id: 'q-big',
    payload: { text: 'x'.repeat(5_000) },
  });

  it('sends the batch one envelope at a time, sets the oversized one aside and logs it', async () => {
    ingest.mailboxBodyLimit = 2_000;
    const first = await state.writeEnvelope('session-aaa', 'q-1');
    const big = await state.writeEnvelope('session-aaa', 'q-big', oversized);
    const last = await state.writeEnvelope('session-aaa', 'q-3');

    expect(await DeliveryFixture.delivery().deliverAll()).toBe(true);

    expect(ingest.oversizedMailboxRequests).toBeGreaterThan(1);
    expect(ingest.mailboxIds).toEqual(['q-1', 'q-3']);
    expect(await TestRelay.exists(first)).toBe(false);
    expect(await TestRelay.exists(last)).toBe(false);
    expect(await TestRelay.exists(big)).toBe(false);
    expect(await readdir(path.dirname(big))).toEqual(['.q-big.json.bad']);
    expect(await state.relayLog()).toContain('OversizedMailboxFileError');
    expect(await DeliveryFixture.delivery().hasUndelivered()).toBe(false);
  });

  it('sets aside a lone oversized envelope without retrying it', async () => {
    ingest.mailboxBodyLimit = 2_000;
    const big = await state.writeEnvelope('session-aaa', 'q-big', oversized);

    await DeliveryFixture.delivery().deliverAll();

    expect(ingest.oversizedMailboxRequests).toBe(1);
    expect(await TestRelay.exists(big)).toBe(false);
  });

  it('keeps the files when the one-at-a-time retry fails for another reason', async () => {
    ingest.mailboxBodyLimit = 2_000;
    const first = await state.writeEnvelope('session-aaa', 'q-1');
    await state.writeEnvelope('session-aaa', 'q-big', oversized);
    ingest.mailboxStatus = 503;

    await expect(DeliveryFixture.delivery().deliverAll()).rejects.toThrow(
      /could not take/,
    );

    expect(await TestRelay.exists(first)).toBe(true);
  });
});

describe('MailboxDelivery open questions', () => {
  const questionId = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c55';

  async function savedQuestionIds(): Promise<string[]> {
    const text = await readFile(state.config.openQuestionsPath, 'utf8');
    return JSON.parse(text).questionIds;
  }

  it('opens the question of a taken agent.question and saves it before the file goes', async () => {
    await state.writeEnvelope('session-aaa', questionId);

    await DeliveryFixture.delivery().deliverAll();

    expect(await savedQuestionIds()).toEqual([questionId]);
  });

  it('closes the question once the agent’s own agent.answer for it is taken', async () => {
    const questions = new FileOpenQuestions({
      filePath: state.config.openQuestionsPath,
    });
    await state.writeEnvelope('session-aaa', questionId);
    await DeliveryFixture.delivery(questions).deliverAll();
    await state.writeEnvelope(
      'session-aaa',
      'withdrawal',
      JSON.stringify({
        kind: 'agent.answer',
        id: 'withdrawal',
        payload: { questionId },
      }),
    );

    await DeliveryFixture.delivery(questions).deliverAll();

    expect(await savedQuestionIds()).toEqual([]);
  });

  it('opens nothing for an envelope Mission Control rejects, or whose id is not a UUID', async () => {
    await state.writeEnvelope('session-aaa', questionId);
    await state.writeEnvelope('session-aaa', 'q-1');
    ingest.invalidMailboxIds.set(questionId, 'malformed');

    await DeliveryFixture.delivery().deliverAll();

    expect(await TestRelay.exists(state.config.openQuestionsPath)).toBe(false);
  });
});

describe('MailboxDelivery refusing a note', () => {
  const noteId = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c05';

  it.each(['mission.observation', 'agent.report'])(
    'a refused %s leaves its record before the file is deleted',
    async (kind) => {
      ingest.invalidMailboxIds.set(noteId, 'observation-limit');
      const file = await state.writeEnvelope(
        'session-aaa',
        noteId,
        JSON.stringify({ kind, id: noteId }),
      );

      await DeliveryFixture.delivery().deliverAll();

      const record = await readFile(
        new SessionMailbox({
          root: state.config.mailboxRoot,
          sessionId: 'session-aaa',
        }).refusedNoteFile(noteId),
        'utf8',
      );
      expect(await TestRelay.exists(file)).toBe(false);
      expect(validateRefusedNote(JSON.parse(record))).toEqual({
        ok: true,
        value: {
          noteId,
          reason: 'observation-limit',
          issues: ['payload: rejected by the test'],
        },
      });
    },
  );

  it.each([
    ['question', MailboxQuestionRefusals],
    ['artifact', MailboxArtifactRefusals],
  ])(
    'still records the note refusal when the %s refusal fails',
    async (_name, refusals) => {
      vi.spyOn(refusals.prototype, 'refuse').mockRejectedValue(
        new Error('cannot write'),
      );
      ingest.invalidMailboxIds.set(noteId, 'observation-limit');
      await state.writeEnvelope(
        'session-aaa',
        noteId,
        JSON.stringify({ kind: 'mission.observation', id: noteId }),
      );

      await DeliveryFixture.delivery().deliverAll();

      expect(
        await TestRelay.exists(
          new SessionMailbox({
            root: state.config.mailboxRoot,
            sessionId: 'session-aaa',
          }).refusedNoteFile(noteId),
        ),
      ).toBe(true);
    },
  );
});
