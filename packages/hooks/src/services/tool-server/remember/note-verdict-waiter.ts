import { rm, readFile } from 'node:fs/promises';

import {
  type RefusedNote,
  validateRefusedNote,
} from '@good-ground-collective/agentic-communication-standards';
import type { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';

import { InboxFile } from '#src/services/inbox-file/inbox-file.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import { MailboxChanges } from '#src/services/mailbox-changes/mailbox-changes.js';

/** What happened to a note while a call waited. */
export type NoteVerdict =
  | { status: 'saved' }
  | { status: 'refused'; reason: string; issues: string[] }
  | { status: 'queued' };

/**
 * Waits for the outbox file of a note to be taken. A note is taken once its outbox file is gone
 * without a refusal record, and refused once the record is there. The relay and the bench daemon
 * write the record before they delete the file, so the file is looked for first and the record
 * after: gone and no record then means saved. A refusal record is deleted once it has been read,
 * so a reply carries it once.
 */
export class NoteVerdictWaiter {
  /** The verdict, or `queued` once `timeoutMs` has passed or `signal` is aborted. */
  async wait(props: {
    mailbox: SessionMailbox;
    noteId: string;
    outboxFile: string;
    timeoutMs: number;
    signal: AbortSignal | undefined;
  }): Promise<NoteVerdict> {
    const deadline = Date.now() + props.timeoutMs;
    const changes = new MailboxChanges(props.mailbox.sessionDirectory);

    try {
      for (;;) {
        const verdict = await NoteVerdictWaiter.look(props);

        if (verdict !== undefined) {
          return verdict;
        }

        const remaining = deadline - Date.now();

        if (remaining <= 0 || props.signal?.aborted === true) {
          return { status: 'queued' };
        }
        await changes.next({
          withinMs: Math.min(NoteVerdictWaiter.POLL_INTERVAL_MS, remaining),
          signal: props.signal,
        });
      }
    } finally {
      changes.close();
    }
  }

  /** How often to look when the file-system watch reports nothing, since a watch can miss events. */
  static readonly POLL_INTERVAL_MS = 1_000;

  private static async look(props: {
    mailbox: SessionMailbox;
    noteId: string;
    outboxFile: string;
  }): Promise<NoteVerdict | undefined> {
    const taken = !(await InboxFile.exists(props.outboxFile));
    const record = props.mailbox.refusedNoteFile(props.noteId);
    const refusal = await NoteVerdictWaiter.readRecord(record);

    if (refusal !== undefined) {
      await rm(record, { force: true });
      return { status: 'refused', ...refusal };
    }

    return taken ? { status: 'saved' } : undefined;
  }

  /** The refusal record's reason and issues. A record that does not follow the contract still means a refusal, so it is read as one with no reason given. `undefined` when there is no record. */
  private static async readRecord(
    file: string,
  ): Promise<Pick<RefusedNote, 'reason' | 'issues'> | undefined> {
    let text: string;

    try {
      text = await readFile(file, 'utf8');
    } catch (cause) {
      if (
        cause instanceof Error &&
        'code' in cause &&
        cause.code === 'ENOENT'
      ) {
        return undefined;
      }
      throw cause;
    }

    const record = jsonLineSchema.safeParse(text);
    const valid = record.success ? validateRefusedNote(record.data) : undefined;

    return valid?.ok === true
      ? { reason: valid.value.reason, issues: valid.value.issues }
      : {
          reason: 'refused',
          issues: ['Dash refused the note but left no readable reason.'],
        };
  }
}
