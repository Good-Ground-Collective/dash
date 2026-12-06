import { readdir, readFile, stat } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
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

class InboxFixture {
  static readonly SESSION = 'session-a';
  static readonly ARTIFACT = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8a01';
  static readonly STATUS_ID = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8a02';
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

  static status(
    verdict: 'accepted' | 'rejected' = 'rejected',
    id: string = InboxFixture.STATUS_ID,
  ) {
    return {
      sessionId: InboxFixture.SESSION,
      fileName: `${InboxFixture.ARTIFACT}.v2.status.json`,
      envelope: {
        schemaVersion: '1.0',
        kind: 'artifact.status',
        id,
        emittedAt: '2026-12-05T10:00:00.000Z',
        payload: {
          sessionId: InboxFixture.SESSION,
          artifactId: InboxFixture.ARTIFACT,
          artifactVersion: 2,
          state: verdict,
          problems:
            verdict === 'accepted'
              ? []
              : [{ code: 'overflow', message: 'Too wide', width: 'compact' }],
        },
      },
    };
  }

  static comment() {
    return {
      sessionId: InboxFixture.SESSION,
      fileName: `${InboxFixture.COMMENT_ID}.comment.json`,
      envelope: {
        schemaVersion: '1.0',
        kind: 'artifact.comment',
        id: InboxFixture.COMMENT_ID,
        emittedAt: '2026-12-05T10:00:00.000Z',
        payload: {
          sessionId: InboxFixture.SESSION,
          artifactId: InboxFixture.ARTIFACT,
          artifactVersion: 2,
          body: 'Make this bigger',
          author: { displayName: 'Seth' },
        },
      },
    };
  }
}

describe('InboxItemFile statuses and comments', () => {
  it('writes a status and a comment to the inbox under their feed names, then acknowledges them by envelope id', async () => {
    const mailbox = await state.createSession(InboxFixture.SESSION);
    ingest.inboxRoute.items = [InboxFixture.status(), InboxFixture.comment()];

    expect(await InboxFixture.poller().pollOnce()).toBe(true);

    expect((await readdir(mailbox.inboxDirectory)).sort()).toEqual([
      `${InboxFixture.ARTIFACT}.v2.status.json`,
      `${InboxFixture.COMMENT_ID}.comment.json`,
    ]);
    const status = JSON.parse(
      await readFile(mailbox.statusFile(InboxFixture.ARTIFACT, 2), 'utf8'),
    );
    expect(status.payload.state).toBe('rejected');
    expect(
      (await stat(mailbox.commentFile(InboxFixture.COMMENT_ID))).mode & 0o777,
    ).toBe(0o600);
    expect(ingest.inboxRoute.ackBatches).toEqual([
      [InboxFixture.STATUS_ID, InboxFixture.COMMENT_ID],
    ]);
  });

  it('replaces the verdict file of a version with a later verdict', async () => {
    const mailbox = await state.createSession(InboxFixture.SESSION);
    ingest.inboxRoute.items = [InboxFixture.status('rejected')];
    await InboxFixture.poller().pollOnce();
    ingest.inboxRoute.items = [
      InboxFixture.status('accepted', '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8a09'),
    ];

    await InboxFixture.poller().pollOnce();

    const status = JSON.parse(
      await readFile(mailbox.statusFile(InboxFixture.ARTIFACT, 2), 'utf8'),
    );
    expect(status.payload.state).toBe('accepted');
  });
});

describe('InboxItemFile items it will not write', () => {
  it('skips, logs and acknowledges an item with an unexpected file name, writing nothing', async () => {
    const mailbox = await state.createSession(InboxFixture.SESSION);
    ingest.inboxRoute.items = [
      { ...InboxFixture.comment(), fileName: '../../escape.json' },
      { ...InboxFixture.status(), fileName: 'wrong.status.json' },
    ];

    await InboxFixture.poller().pollOnce();

    expect(await TestRelay.exists(mailbox.inboxDirectory)).toBe(false);
    expect(await state.relayLog()).toContain('UnexpectedInboxFileError');
    expect(ingest.inboxRoute.ackBatches).toEqual([
      [InboxFixture.COMMENT_ID, InboxFixture.STATUS_ID],
    ]);
  });

  it('skips, logs and acknowledges an item for a session that does not exist locally', async () => {
    ingest.inboxRoute.items = [InboxFixture.comment()];

    await InboxFixture.poller().pollOnce();

    expect(await TestRelay.exists(state.config.mailboxRoot)).toBe(false);
    expect(await state.relayLog()).toContain('InboxSessionGoneError');
    expect(ingest.inboxRoute.ackBatches).toEqual([[InboxFixture.COMMENT_ID]]);
  });

  it('skips an item whose envelope names another session than the one it is addressed to', async () => {
    const mailbox = await state.createSession('session-b');
    ingest.inboxRoute.items = [
      { ...InboxFixture.comment(), sessionId: 'session-b' },
    ];

    await InboxFixture.poller().pollOnce();

    expect(await TestRelay.exists(mailbox.inboxDirectory)).toBe(false);
    expect(await state.relayLog()).toContain('another session');
  });
});
