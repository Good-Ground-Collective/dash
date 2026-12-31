import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { validateRefusedNote } from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { TestRelay } from '#src/__tests__/support/test-relay.js';
import { MailboxNoteRefusals } from '#src/services/note-refusals/note-refusals.js';

const noteId = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c05';
const sessionId = 'session-a';

let state: ScratchState;
let refusals: MailboxNoteRefusals;
let mailbox: SessionMailbox;

beforeEach(() => {
  state = new ScratchState();
  refusals = new MailboxNoteRefusals({ config: state.config });
  mailbox = new SessionMailbox({ root: state.config.mailboxRoot, sessionId });
});

afterEach(async () => {
  await state.remove();
});

interface NoteEnvelope {
  kind: string;
  id: string;
}

class Refusal {
  static refuse(
    envelope: NoteEnvelope,
    issues = [{ path: 'payload.note', message: 'Too long.' }],
    reason = 'malformed',
  ): Promise<void> {
    return refusals.refuse({
      file: path.join(mailbox.outboxDirectory, `${noteId}.json`),
      envelope,
      reason,
      issues,
    });
  }
}

describe('MailboxNoteRefusals', () => {
  it.each([
    'mission.decision',
    'mission.problem',
    'mission.observation',
    'mission.handoff',
    'agent.report',
  ])('writes a refused-note record for the kind %s', async (kind) => {
    await Refusal.refuse({ kind, id: noteId });

    expect(
      validateRefusedNote(
        JSON.parse(await readFile(mailbox.refusedNoteFile(noteId), 'utf8')),
      ),
    ).toEqual({
      ok: true,
      value: {
        noteId,
        reason: 'malformed',
        issues: ['payload.note: Too long.'],
      },
    });
  });

  it('writes nothing for an envelope of another kind', async () => {
    await Refusal.refuse({ kind: 'agent.question', id: noteId });

    expect(await TestRelay.exists(mailbox.refusedNoteFile(noteId))).toBe(false);
  });

  it('writes the reason as the one issue when the server named none', async () => {
    await Refusal.refuse(
      { kind: 'mission.handoff', id: noteId },
      [],
      'too-large',
    );

    expect(
      JSON.parse(await readFile(mailbox.refusedNoteFile(noteId), 'utf8')),
    ).toEqual({ noteId, reason: 'too-large', issues: ['too-large'] });
  });

  it('keeps the record within the limits of the contract', async () => {
    await Refusal.refuse(
      { kind: 'mission.handoff', id: noteId },
      Array.from({ length: 60 }, () => ({
        path: '',
        message: 'x'.repeat(600),
      })),
    );

    expect(
      validateRefusedNote(
        JSON.parse(await readFile(mailbox.refusedNoteFile(noteId), 'utf8')),
      ).ok,
    ).toBe(true);
  });
});
