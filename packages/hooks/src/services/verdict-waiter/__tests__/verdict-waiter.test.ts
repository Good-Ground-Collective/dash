import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { VerdictFiles } from '#src/__tests__/support/verdict-files/verdict-files.js';
import { MailboxChanges } from '#src/services/mailbox-changes/mailbox-changes.js';
import { MailboxVerdictWaiter } from '#src/services/verdict-waiter/verdict-waiter.js';

let root: string;
let mailbox: SessionMailbox;

class Target {
  static for(props: { timeoutMs: number; signal?: AbortSignal | undefined }) {
    return {
      mailbox,
      sessionId: VerdictFiles.SESSION,
      artifactId: VerdictFiles.ARTIFACT,
      version: 1,
      ...props,
    };
  }
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'dash-verdict-'));
  mailbox = new SessionMailbox({ root, sessionId: VerdictFiles.SESSION });
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await rm(root, { recursive: true, force: true });
});

describe('MailboxVerdictWaiter finding a verdict', () => {
  it('answers at once when the verdict is already there', async () => {
    const file = await VerdictFiles.writeStatus({
      mailbox,
      content: VerdictFiles.status(),
    });

    expect(
      await new MailboxVerdictWaiter().wait(Target.for({ timeoutMs: 0 })),
    ).toEqual({
      status: 'accepted',
      file,
      verdict: VerdictFiles.status().payload,
    });
  });

  it('answers once the verdict lands during the wait, and leaves the file where it is', async () => {
    const waiting = new MailboxVerdictWaiter().wait(
      Target.for({ timeoutMs: 10_000 }),
    );
    const content = VerdictFiles.status({
      state: 'rejected',
      url: undefined,
      problems: [{ code: 'overflow', message: 'Too wide.', width: 'compact' }],
    });
    const file = await VerdictFiles.writeStatus({ mailbox, content });

    expect(await RealWait.within(waiting, 'the verdict')).toEqual({
      status: 'rejected',
      file,
      verdict: content.payload,
    });
    expect(
      await new MailboxVerdictWaiter().wait(Target.for({ timeoutMs: 0 })),
    ).toEqual({ status: 'rejected', file, verdict: content.payload });
  });

  it('answers with the refusal when the forwarder records one', async () => {
    const file = await VerdictFiles.writeRefusal({
      mailbox,
      content: VerdictFiles.refusal(),
    });

    expect(
      await new MailboxVerdictWaiter().wait(Target.for({ timeoutMs: 0 })),
    ).toEqual({
      status: 'refused',
      file,
      reason: 'invalid',
      issues: [{ path: 'variants.0', message: 'The page is not valid.' }],
    });
  });
});

describe('MailboxVerdictWaiter running out of time', () => {
  it('says it timed out and names the files that are not a verdict for the version', async () => {
    const file = await VerdictFiles.writeStatus({
      mailbox,
      content: VerdictFiles.status({ artifactVersion: 2 }),
    });

    expect(
      await new MailboxVerdictWaiter({ pollIntervalMs: 10 }).wait(
        Target.for({ timeoutMs: 50 }),
      ),
    ).toEqual({ status: 'timed-out', unusableFiles: [file] });
  });

  it('finds a verdict that lands during the last wait before the limit', async () => {
    const original = MailboxChanges.prototype.next;
    let written: string | undefined;
    vi.spyOn(MailboxChanges.prototype, 'next').mockImplementationOnce(
      async function (this: MailboxChanges, props) {
        written = await VerdictFiles.writeStatus({
          mailbox,
          content: VerdictFiles.status(),
        });
        return original.call(this, props);
      },
    );

    expect(
      await new MailboxVerdictWaiter({ pollIntervalMs: 60_000 }).wait(
        Target.for({ timeoutMs: 50 }),
      ),
    ).toEqual({
      status: 'accepted',
      file: written,
      verdict: VerdictFiles.status().payload,
    });
  });

  it('waits the whole limit on a fake clock when nothing arrives', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const outcome = RealWait.within(
      new MailboxVerdictWaiter().wait(
        Target.for({ timeoutMs: MailboxVerdictWaiter.LIMIT_MS }),
      ),
      'the wait to end',
    );

    await vi.advanceTimersByTimeAsync(MailboxVerdictWaiter.LIMIT_MS);

    expect(await outcome).toEqual({ status: 'timed-out', unusableFiles: [] });
  });
});

describe('MailboxVerdictWaiter being cancelled', () => {
  it('stops at once when the signal is aborted', async () => {
    const controller = new AbortController();
    const waiting = new MailboxVerdictWaiter().wait(
      Target.for({ timeoutMs: 60_000, signal: controller.signal }),
    );

    controller.abort();

    expect(await RealWait.within(waiting, 'the wait to stop')).toEqual({
      status: 'cancelled',
    });
  });

  it('stops at once when the signal was aborted before the wait began', async () => {
    expect(
      await new MailboxVerdictWaiter().wait(
        Target.for({ timeoutMs: 60_000, signal: AbortSignal.abort() }),
      ),
    ).toEqual({ status: 'cancelled' });
  });
});
