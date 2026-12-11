import { mkdir, readdir, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { PermissionAskSweep } from '#src/services/permission-router/pending/permission-ask-sweep.js';
import { PendingPermissions } from '#src/services/permission-router/pending/pending-permissions.js';

let state: ScratchState;
let pending: PendingPermissions;

class Folder {
  static readonly SESSION = 'session-1';

  static path(state: ScratchState): string {
    return path.join(state.directory, 'permission-asks', Folder.SESSION);
  }
}

beforeEach(() => {
  state = new ScratchState();
  pending = new PendingPermissions({ config: state.config });
});

afterEach(async () => {
  await state.remove();
});

describe('PendingPermissions claim', () => {
  it('claims the one live ask with the fingerprint and marks it ran', async () => {
    await pending.register({
      sessionId: Folder.SESSION,
      questionId: 'q-1',
      fingerprint: 'fp-a',
    });
    await pending.register({
      sessionId: Folder.SESSION,
      questionId: 'q-2',
      fingerprint: 'fp-b',
    });

    expect(
      await pending.claim({ sessionId: Folder.SESSION, fingerprint: 'fp-a' }),
    ).toBe('q-1');
    expect(
      await pending.hasRan({ sessionId: Folder.SESSION, questionId: 'q-1' }),
    ).toBe(true);
    expect(
      await pending.hasRan({ sessionId: Folder.SESSION, questionId: 'q-2' }),
    ).toBe(false);
  });

  it('claims nothing, and marks nothing, when two live asks share the fingerprint', async () => {
    for (const questionId of ['q-1', 'q-2']) {
      await pending.register({
        sessionId: Folder.SESSION,
        questionId,
        fingerprint: 'fp-a',
      });
    }

    expect(
      await pending.claim({ sessionId: Folder.SESSION, fingerprint: 'fp-a' }),
    ).toBeUndefined();
    expect(await readdir(Folder.path(state))).toEqual(['q-1.ask', 'q-2.ask']);
  });
});

describe('PendingPermissions claim without a match', () => {
  it('claims nothing in another session', async () => {
    await pending.register({
      sessionId: Folder.SESSION,
      questionId: 'q-1',
      fingerprint: 'fp-a',
    });

    expect(
      await pending.claim({ sessionId: 'other', fingerprint: 'fp-a' }),
    ).toBeUndefined();
  });

  it('claims nothing, and makes no folder, when the session has no asks', async () => {
    expect(
      await pending.claim({ sessionId: Folder.SESSION, fingerprint: 'fp-a' }),
    ).toBeUndefined();
    await expect(stat(Folder.path(state))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('spends the token of a call Dash allowed instead of claiming an identical ask', async () => {
    await pending.register({
      sessionId: Folder.SESSION,
      questionId: 'q-2',
      fingerprint: 'fp-a',
    });
    await pending.allowedFromDash({
      sessionId: Folder.SESSION,
      fingerprint: 'fp-a',
    });

    expect(
      await pending.claim({ sessionId: Folder.SESSION, fingerprint: 'fp-a' }),
    ).toBeUndefined();
    expect(
      await pending.claim({ sessionId: Folder.SESSION, fingerprint: 'fp-a' }),
    ).toBe('q-2');
  });

  it('claims the ask once when two tool calls finish at the same moment', async () => {
    await pending.register({
      sessionId: Folder.SESSION,
      questionId: 'q-1',
      fingerprint: 'fp-a',
    });

    const claims = await Promise.all([
      pending.claim({ sessionId: Folder.SESSION, fingerprint: 'fp-a' }),
      pending.claim({ sessionId: Folder.SESSION, fingerprint: 'fp-a' }),
    ]);

    expect(claims.filter((claim) => claim !== undefined)).toEqual(['q-1']);
  });
});

describe('PendingPermissions leftovers', () => {
  it('ignores and removes the record of a hook whose process has gone', async () => {
    await pending.register({
      sessionId: Folder.SESSION,
      questionId: 'q-1',
      fingerprint: 'fp-a',
    });
    await writeFile(
      path.join(Folder.path(state), 'q-1.ask'),
      JSON.stringify({ fingerprint: 'fp-a', pid: 2_147_483_000 }),
    );

    expect(
      await pending.claim({ sessionId: Folder.SESSION, fingerprint: 'fp-a' }),
    ).toBeUndefined();
    await expect(stat(Folder.path(state))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('removes a record that is not readable', async () => {
    await pending.register({
      sessionId: Folder.SESSION,
      questionId: 'q-1',
      fingerprint: 'fp-a',
    });
    await writeFile(path.join(Folder.path(state), 'q-1.ask'), 'not json');

    await pending.claim({ sessionId: Folder.SESSION, fingerprint: 'fp-b' });

    await expect(stat(Folder.path(state))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });
});

describe('PendingPermissions clearing out', () => {
  it('removes asks, marks and tokens left behind long ago, so nothing piles up', async () => {
    await pending.register({
      sessionId: Folder.SESSION,
      questionId: 'q-1',
      fingerprint: 'fp-a',
    });
    await pending.claim({ sessionId: Folder.SESSION, fingerprint: 'fp-a' });
    await pending.register({
      sessionId: Folder.SESSION,
      questionId: 'q-2',
      fingerprint: 'fp-b',
    });
    await pending.allowedFromDash({
      sessionId: Folder.SESSION,
      fingerprint: 'fp-c',
    });
    const longAgo = new Date(Date.now() - 2 * 60 * 60_000);
    for (const name of await readdir(Folder.path(state))) {
      await utimes(path.join(Folder.path(state), name), longAgo, longAgo);
    }

    await pending.register({
      sessionId: Folder.SESSION,
      questionId: 'q-3',
      fingerprint: 'fp-d',
    });

    expect(await readdir(Folder.path(state))).toEqual(['q-3.ask']);
  });

  it('release removes the ask and its mark, and then the empty session folder', async () => {
    await pending.register({
      sessionId: Folder.SESSION,
      questionId: 'q-1',
      fingerprint: 'fp-a',
    });
    await pending.claim({ sessionId: Folder.SESSION, fingerprint: 'fp-a' });

    await pending.release({ sessionId: Folder.SESSION, questionId: 'q-1' });

    await expect(stat(Folder.path(state))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  });

  it('release leaves the folder while a token or another ask is in it, and ignores a folder already gone', async () => {
    await pending.register({
      sessionId: Folder.SESSION,
      questionId: 'q-1',
      fingerprint: 'fp-a',
    });
    await pending.register({
      sessionId: Folder.SESSION,
      questionId: 'q-2',
      fingerprint: 'fp-b',
    });

    await pending.release({ sessionId: Folder.SESSION, questionId: 'q-1' });
    expect(await readdir(Folder.path(state))).toEqual(['q-2.ask']);

    await pending.release({ sessionId: Folder.SESSION, questionId: 'q-2' });
    await expect(
      pending.release({ sessionId: Folder.SESSION, questionId: 'q-2' }),
    ).resolves.toBeUndefined();
  });
});

describe('PendingPermissions clearing out other sessions', () => {
  const root = () => path.join(state.directory, 'permission-asks');

  it('removes the stale files and empty folders of sessions that never ran again, and leaves a live ask alone', async () => {
    await mkdir(path.join(root(), 'empty'), { recursive: true });
    await mkdir(path.join(root(), 'stale'), { recursive: true });
    const stale = path.join(root(), 'stale', 'old.allowed');
    await writeFile(stale, '');
    const longAgo = new Date(Date.now() - 2 * 60 * 60_000);
    await utimes(stale, longAgo, longAgo);
    await pending.register({
      sessionId: 'live',
      questionId: 'q-9',
      fingerprint: 'fp-z',
    });

    await pending.register({
      sessionId: Folder.SESSION,
      questionId: 'q-1',
      fingerprint: 'fp-a',
    });

    expect((await readdir(root())).sort()).toEqual(['live', Folder.SESSION]);
    expect(await readdir(path.join(root(), 'live'))).toEqual(['q-9.ask']);
  });

  it('looks at no more than a bounded number of other folders', async () => {
    const extra = 10;
    for (
      let index = 0;
      index < PermissionAskSweep.OTHER_SESSIONS_LIMIT + extra;
      index += 1
    ) {
      await mkdir(path.join(root(), `s-${index}`), { recursive: true });
    }

    await pending.register({
      sessionId: Folder.SESSION,
      questionId: 'q-1',
      fingerprint: 'fp-a',
    });

    expect(await readdir(root())).toHaveLength(extra + 1);
  });

  it('registers all the same when another session cannot be cleaned', async () => {
    await mkdir(root(), { recursive: true });
    await writeFile(path.join(root(), 'not-a-folder'), 'x');

    await expect(
      pending.register({
        sessionId: Folder.SESSION,
        questionId: 'q-1',
        fingerprint: 'fp-a',
      }),
    ).resolves.toBeUndefined();
    expect(await readdir(Folder.path(state))).toEqual(['q-1.ask']);
  });
});

describe('PendingPermissions hasLiveAsk', () => {
  it('is true for an ask whose hook is alive, and removes nothing', async () => {
    await pending.register({
      sessionId: Folder.SESSION,
      questionId: 'q-1',
      fingerprint: 'fp-a',
    });

    expect(await pending.hasLiveAsk(Folder.SESSION)).toBe(true);
    expect(await readdir(Folder.path(state))).toEqual(['q-1.ask']);
  });

  it('is false for another session, a missing folder, a ran mark, a token and a record whose process has gone', async () => {
    expect(await pending.hasLiveAsk(Folder.SESSION)).toBe(false);

    await pending.register({
      sessionId: Folder.SESSION,
      questionId: 'q-1',
      fingerprint: 'fp-a',
    });
    expect(await pending.hasLiveAsk('other')).toBe(false);

    await pending.claim({ sessionId: Folder.SESSION, fingerprint: 'fp-a' });
    await pending.allowedFromDash({
      sessionId: Folder.SESSION,
      fingerprint: 'fp-b',
    });
    await writeFile(
      path.join(Folder.path(state), 'q-2.ask'),
      JSON.stringify({ fingerprint: 'fp-c', pid: 2_147_483_000 }),
    );

    expect(await pending.hasLiveAsk(Folder.SESSION)).toBe(false);
    expect(await readdir(Folder.path(state))).toContain('q-2.ask');
  });
});
