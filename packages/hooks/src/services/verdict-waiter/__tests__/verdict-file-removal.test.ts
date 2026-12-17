import { mkdtempSync } from 'node:fs';
import { readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { VerdictFiles } from '#src/__tests__/support/verdict-files/verdict-files.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import { VerdictFileRemoval } from '#src/services/verdict-waiter/verdict-file-removal.js';

let root: string;
let mailbox: SessionMailbox;
let removal: VerdictFileRemoval;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'dash-verdict-'));
  mailbox = new SessionMailbox({ root, sessionId: VerdictFiles.SESSION });
  removal = new VerdictFileRemoval({
    log: new FileHookLog({ logPath: path.join(root, 'hooks.log') }),
    event: 'publish_artifact',
  });
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('VerdictFileRemoval', () => {
  it.each(['accepted', 'rejected'] as const)(
    'removes the inbox file of a verdict that was %s',
    async (status) => {
      const content = VerdictFiles.status({
        state: status,
        url: undefined,
        problems:
          status === 'rejected'
            ? [{ code: 'overflow', message: 'Too wide.' }]
            : [],
      });
      const file = await VerdictFiles.writeStatus({ mailbox, content });

      await removal.afterReading({ status, file, verdict: content.payload });

      await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
    },
  );

  it('leaves a refusal record, which belongs to whoever published', async () => {
    const file = await VerdictFiles.writeRefusal({
      mailbox,
      content: VerdictFiles.refusal(),
    });

    await removal.afterReading({
      status: 'refused',
      file,
      reason: 'invalid',
      issues: [],
    });

    expect((await stat(file)).isFile()).toBe(true);
  });

  it('logs a file it cannot remove, and does not throw', async () => {
    await writeFile(path.join(root, 'file'), 'x');

    await removal.afterReading({
      status: 'accepted',
      file: path.join(root, 'file', 'inside'),
      verdict: VerdictFiles.status().payload,
    });

    expect(await readFile(path.join(root, 'hooks.log'), 'utf8')).toMatch(
      /publish_artifact pid=\d+ Error: ENOTDIR/,
    );
  });
});
