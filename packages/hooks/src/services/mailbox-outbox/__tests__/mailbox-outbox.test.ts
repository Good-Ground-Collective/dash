import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { MailboxOutbox } from '#src/services/mailbox-outbox/mailbox-outbox.js';

let state: ScratchState;

beforeEach(() => {
  state = new ScratchState();
});

afterEach(async () => {
  await state.remove();
});

describe('MailboxOutbox', () => {
  it('finds nothing when the mailbox root does not exist', async () => {
    expect(await MailboxOutbox.hasWaiting(state.config.mailboxRoot)).toBe(
      false,
    );
  });

  it('lists envelope files across sessions in order, skipping dot-files, other extensions and inboxes', async () => {
    const b = await state.writeEnvelope('session-bbb', 'q-2');
    const a2 = await state.writeEnvelope('session-aaa', 'q-3');
    const a1 = await state.writeEnvelope('session-aaa', 'q-1');
    await state.writeEnvelope('session-aaa', '.q-tmp');
    await writeFile(path.join(path.dirname(a1), 'q-1.json.bad'), '');
    const inbox = path.join(state.config.mailboxRoot, 'session-aaa', 'inbox');
    await mkdir(inbox, { recursive: true });
    await writeFile(path.join(inbox, 'q-1.answer.json'), '{}');

    expect(await MailboxOutbox.waiting(state.config.mailboxRoot)).toEqual([
      a1,
      a2,
      b,
    ]);
    expect(await MailboxOutbox.hasWaiting(state.config.mailboxRoot)).toBe(true);
  });

  it('does not treat the reader lease folder as a session', async () => {
    const readers = SessionMailbox.readersDirectory(state.config.mailboxRoot);
    await mkdir(readers, { recursive: true });
    await writeFile(path.join(readers, 'hooks-relay.json'), '{}');
    const envelope = await state.writeEnvelope('session-aaa', 'q-2');

    expect(await MailboxOutbox.waiting(state.config.mailboxRoot)).toEqual([
      envelope,
    ]);
  });
});
