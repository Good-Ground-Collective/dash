import { mkdir, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { FileLock } from '#src/services/file-lock/file-lock.js';
import { OutboxRetention } from '#src/services/outbox-retention/outbox-retention.js';
import { RelayCursorStore } from '#src/services/relay-cursor-store/relay-cursor-store.js';

const now = new Date('2026-11-27T09:30:00Z');
const longAgo = new Date('2026-01-01T00:00:00Z');
const stem = 'session-one';

let state: ScratchState;

beforeEach(() => {
  state = new ScratchState();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await state.remove();
});

/** Writes an expired outbox with a relay cursor, and answers whether files still exist. */
class RetentionFixture {
  static async exists(file: string): Promise<boolean> {
    return stat(file).then(
      () => true,
      () => false,
    );
  }

  /** Resolves once something other than the caller's own hold asks for a lock: the next `hold` call. */
  static nextLockRequest(): Promise<void> {
    const hold = FileLock.prototype.hold;
    return new Promise((resolve) => {
      vi.spyOn(FileLock.prototype, 'hold').mockImplementationOnce(function (
        this: FileLock,
        work,
      ) {
        resolve();
        return hold.call(this, work);
      });
    });
  }

  static async writeExpiredOutbox(): Promise<{
    outbox: string;
    cursor: string;
    lock: string;
  }> {
    const outbox = path.join(state.config.outboxDirectory, `${stem}.jsonl`);
    await mkdir(state.config.outboxDirectory, { recursive: true });
    await mkdir(state.config.sessionsDirectory, { recursive: true });
    await writeFile(outbox, '{}\n');
    await utimes(outbox, longAgo, longAgo);
    await RelayCursorStore.save(state.config.relayCursorsDirectory, stem, {
      inode: 1,
      offset: 3,
      ackedSeq: 0,
    });

    return {
      outbox,
      cursor: RelayCursorStore.cursorPath(
        state.config.relayCursorsDirectory,
        stem,
      ),
      lock: path.join(state.config.sessionsDirectory, `${stem}.json.lock`),
    };
  }
}

const expiredSessionFiles = [
  'old.json',
  'old.json.lock',
  'old.json.lock.abc-123.claimed',
  'old.json.lock.abc-123.pending',
  'old.json.123.tmp',
];

describe('OutboxRetention', () => {
  it("removes an expired outbox's cursor and outbox only once the session's lock is free", async () => {
    const files = await RetentionFixture.writeExpiredOutbox();
    let pruning: Promise<string[]> | undefined;

    await new FileLock({ lockPath: files.lock }).hold(async () => {
      const requested = RetentionFixture.nextLockRequest();
      pruning = OutboxRetention.prune(state.config, now);
      await requested;

      expect(await RetentionFixture.exists(files.outbox)).toBe(true);
      expect(await RetentionFixture.exists(files.cursor)).toBe(true);
    });

    expect(await pruning).toEqual([files.outbox]);
    expect(await RetentionFixture.exists(files.outbox)).toBe(false);
    expect(await RetentionFixture.exists(files.cursor)).toBe(false);
  });

  it('keeps an outbox that a resumed session wrote to while retention waited for the lock', async () => {
    const files = await RetentionFixture.writeExpiredOutbox();
    let pruning: Promise<string[]> | undefined;

    await new FileLock({ lockPath: files.lock }).hold(async () => {
      const requested = RetentionFixture.nextLockRequest();
      pruning = OutboxRetention.prune(state.config, now);
      await requested;

      expect(await RetentionFixture.exists(files.outbox)).toBe(true);
      expect(await RetentionFixture.exists(files.cursor)).toBe(true);

      await utimes(files.outbox, now, now);
    });

    expect(await pruning).toEqual([]);
    expect(await RetentionFixture.exists(files.outbox)).toBe(true);
    expect(await RetentionFixture.exists(files.cursor)).toBe(true);
  });
});

describe('OutboxRetention in sessions', () => {
  it('deletes expired lock directories, claim, pending and temporary files a killed hook left in sessions', async () => {
    await mkdir(state.config.sessionsDirectory, { recursive: true });
    const files = expiredSessionFiles.map((name) =>
      path.join(state.config.sessionsDirectory, name),
    );
    const fresh = path.join(state.config.sessionsDirectory, 'live.json.lock');
    for (const file of [...files, fresh]) {
      if (file.endsWith('.json.lock')) {
        await mkdir(file);
        await writeFile(path.join(file, '3'), 'x');
        await writeFile(path.join(file, '3.released'), 'x');
      } else {
        await writeFile(file, 'x');
      }
    }
    for (const file of files) {
      await utimes(file, longAgo, longAgo);
    }

    expect((await OutboxRetention.prune(state.config, now)).sort()).toEqual(
      [...files].sort(),
    );
    expect(await RetentionFixture.exists(fresh)).toBe(true);
  });

  it("deletes an expired lock file an earlier version's killed hook left in sessions", async () => {
    await mkdir(state.config.sessionsDirectory, { recursive: true });
    const legacy = path.join(
      state.config.sessionsDirectory,
      'legacy.json.lock',
    );
    await writeFile(legacy, '');
    await utimes(legacy, longAgo, longAgo);

    expect(await OutboxRetention.prune(state.config, now)).toEqual([legacy]);
    expect(await RetentionFixture.exists(legacy)).toBe(false);
  });
});

describe('OutboxRetention in mailboxes', () => {
  const sessionFolder = (name: string) =>
    path.join(state.config.mailboxRoot, name);

  it('deletes a session folder nothing has touched for 7 days, with its outbox and inbox', async () => {
    const file = await state.writeEnvelope('session-old', 'q-1');
    const inbox = path.join(sessionFolder('session-old'), 'inbox');
    await mkdir(inbox);
    const answer = path.join(inbox, 'q-1.answer.json');
    await writeFile(answer, '{}');
    for (const entry of [
      file,
      answer,
      path.dirname(file),
      inbox,
      sessionFolder('session-old'),
    ]) {
      await utimes(entry, longAgo, longAgo);
    }

    const removed = await OutboxRetention.prune(state.config, now);

    expect(removed).toEqual([sessionFolder('session-old')]);
    expect(await RetentionFixture.exists(sessionFolder('session-old'))).toBe(
      false,
    );
    expect(await RetentionFixture.exists(state.config.mailboxRoot)).toBe(true);
  });

  it('keeps a folder whose newest file is recent even when everything else is old', async () => {
    const old = await state.writeEnvelope('session-busy', 'q-old');
    const fresh = await state.writeEnvelope('session-busy', 'q-new');
    await utimes(old, longAgo, longAgo);
    await utimes(fresh, now, now);
    for (const entry of [path.dirname(old), sessionFolder('session-busy')]) {
      await utimes(entry, longAgo, longAgo);
    }

    expect(await OutboxRetention.prune(state.config, now)).toEqual([]);
    expect(await RetentionFixture.exists(old)).toBe(true);
  });

  it('never prunes the reader lease folder, however old its files look', async () => {
    const readers = SessionMailbox.readersDirectory(state.config.mailboxRoot);
    const lease = path.join(readers, 'hooks-relay.json');
    await mkdir(readers, { recursive: true });
    await writeFile(lease, '{}');
    for (const entry of [lease, readers]) {
      await utimes(entry, longAgo, longAgo);
    }

    expect(await OutboxRetention.prune(state.config, now)).toEqual([]);
    expect(await RetentionFixture.exists(lease)).toBe(true);
  });

  it('keeps a folder inside the retention period', async () => {
    const file = await state.writeEnvelope('session-new', 'q-1');
    const sixDaysAgo = new Date(now.getTime() - 6 * OutboxRetention.DAY_MS);
    for (const entry of [
      file,
      path.dirname(file),
      sessionFolder('session-new'),
    ]) {
      await utimes(entry, sixDaysAgo, sixDaysAgo);
    }

    expect(await OutboxRetention.prune(state.config, now)).toEqual([]);
  });
});

describe('OutboxRetention of withdrawn asks', () => {
  const askFolder = (name: string) =>
    path.join(state.config.withdrawnAsksDirectory, name);

  it('deletes the withdrawn-ask folder of a session that never got an answer and keeps a fresh one', async () => {
    const oldFile = path.join(askFolder('session-old'), 'toolu_1.json');
    const freshFile = path.join(askFolder('session-new'), 'toolu_2.json');
    await mkdir(askFolder('session-old'), { recursive: true });
    await mkdir(askFolder('session-new'), { recursive: true });
    await writeFile(oldFile, '{}');
    await writeFile(freshFile, '{}');
    for (const entry of [oldFile, askFolder('session-old')]) {
      await utimes(entry, longAgo, longAgo);
    }
    for (const entry of [freshFile, askFolder('session-new')]) {
      await utimes(entry, now, now);
    }

    const removed = await OutboxRetention.prune(state.config, now);

    expect(removed).toEqual([askFolder('session-old')]);
    expect(await RetentionFixture.exists(askFolder('session-old'))).toBe(false);
    expect(await RetentionFixture.exists(freshFile)).toBe(true);
  });
});

describe('OutboxRetention of artifact content', () => {
  const sessionFolder = (name: string) =>
    path.join(state.config.mailboxRoot, name);

  it('deletes the artifact content of a session folder nothing has touched for 7 days, and keeps the folder while content is recent', async () => {
    const file = await state.writeEnvelope('session-old', 'q-1');
    const artifacts = path.join(sessionFolder('session-old'), 'artifacts');
    await mkdir(artifacts);
    const content = path.join(artifacts, 'a'.repeat(64));
    await writeFile(content, '<p>x');
    const everything = [
      file,
      path.dirname(file),
      sessionFolder('session-old'),
      artifacts,
    ];

    await utimes(content, now, now);
    for (const entry of everything) {
      await utimes(entry, longAgo, longAgo);
    }
    expect(await OutboxRetention.prune(state.config, now)).toEqual([]);
    expect(await RetentionFixture.exists(content)).toBe(true);

    await utimes(content, longAgo, longAgo);
    const removed = await OutboxRetention.prune(state.config, now);

    expect(removed).toEqual([sessionFolder('session-old')]);
    expect(await RetentionFixture.exists(content)).toBe(false);
    expect(await RetentionFixture.exists(artifacts)).toBe(false);
  });
});

describe('OutboxRetention against a concurrent mailbox writer', () => {
  it('keeps a file published into an expired folder after the scan, and does not report the folder removed', async () => {
    const folder = path.join(state.config.mailboxRoot, 'session-resumed');
    const old = await state.writeEnvelope('session-resumed', 'q-old');
    const outbox = path.dirname(old);
    for (const entry of [old, outbox, folder]) {
      await utimes(entry, longAgo, longAgo);
    }
    const published = path.join(outbox, 'q-new.json');

    const removed = await OutboxRetention.prune(state.config, now, {
      afterMailboxScan: () => writeFile(published, '{}'),
    });

    expect(removed).toEqual([]);
    expect(await RetentionFixture.exists(published)).toBe(true);
    expect(await RetentionFixture.exists(old)).toBe(false);
  });
});
