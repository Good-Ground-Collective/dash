import { rm, writeFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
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
});

afterEach(async () => {
  await ingest.stop();
  await state.remove();
});

class VerdictFixture {
  static readonly SESSION = 'session-a';
  static readonly ARTIFACT = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8a01';
  static readonly COMMENT_ID = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8a03';

  static poller(): MailboxAnswerPoller {
    return new MailboxAnswerPoller({
      config: state.config,
      mailbox: new MissionControlMailbox({
        config: state.relayConfig(ingest.url),
      }),
      openQuestions,
      log: new FileHookLog({ logPath: state.config.relayLogPath }),
    });
  }

  static item(kind: 'status' | 'comment') {
    const envelope =
      kind === 'status'
        ? {
            kind: 'artifact.status',
            id: '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8a02',
            payload: {
              artifactId: VerdictFixture.ARTIFACT,
              artifactVersion: 2,
              state: 'accepted',
              problems: [],
            },
          }
        : {
            kind: 'artifact.comment',
            id: VerdictFixture.COMMENT_ID,
            payload: {
              artifactId: VerdictFixture.ARTIFACT,
              artifactVersion: 2,
              body: 'Make this bigger',
              author: { displayName: 'Seth' },
            },
          };
    return {
      sessionId: VerdictFixture.SESSION,
      fileName:
        kind === 'status'
          ? `${VerdictFixture.ARTIFACT}.v2.status.json`
          : `${VerdictFixture.COMMENT_ID}.comment.json`,
      envelope: {
        schemaVersion: '1.0',
        emittedAt: '2026-12-05T10:00:00.000Z',
        ...envelope,
        payload: { sessionId: VerdictFixture.SESSION, ...envelope.payload },
      },
    };
  }
}

describe('MailboxAnswerPoller verdicts awaited by the relay', () => {
  beforeEach(() => {
    openQuestions.noteDelivered({
      kind: 'agent.artifact',
      payload: { artifactId: VerdictFixture.ARTIFACT, version: 2 },
    });
  });

  it('ends the wait for a version once its verdict is written', async () => {
    await state.createSession(VerdictFixture.SESSION);
    ingest.inboxRoute.items = [VerdictFixture.item('status')];
    expect(openQuestions.awaitingVerdictSize).toBe(1);

    await VerdictFixture.poller().pollOnce();

    expect(openQuestions.awaitingVerdictSize).toBe(0);
  });

  it('ends the wait for a verdict whose session folder is gone', async () => {
    ingest.inboxRoute.items = [VerdictFixture.item('status')];

    await VerdictFixture.poller().pollOnce();

    expect(openQuestions.awaitingVerdictSize).toBe(0);
  });

  it('keeps waiting for a version while a comment on it is handled, and for a verdict that could not be written', async () => {
    const mailbox = await state.createSession(VerdictFixture.SESSION);
    ingest.inboxRoute.items = [VerdictFixture.item('comment')];
    await VerdictFixture.poller().pollOnce();
    expect(openQuestions.awaitingVerdictSize).toBe(1);

    await rm(mailbox.inboxDirectory, { recursive: true });
    await writeFile(mailbox.inboxDirectory, 'not a folder');
    ingest.inboxRoute.items = [VerdictFixture.item('status')];
    await VerdictFixture.poller().pollOnce();

    expect(openQuestions.awaitingVerdictSize).toBe(1);
  });
});
