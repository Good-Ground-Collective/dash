import path from 'node:path';

import {
  missionDecision,
  missionHandoff,
  missionObservation,
  missionProblem,
  refusalIssueLimit,
  refusalTextLimit,
  type RefusedNote,
} from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { InboxFile } from '#src/services/inbox-file/inbox-file.js';
import type { QuestionIssue } from '#src/services/question-refusals/question-issue.js';

const mailboxNoteRefusalsPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
});

const deliveredNoteSchema = z.looseObject({
  kind: z.enum([
    missionDecision.kind,
    missionProblem.kind,
    missionObservation.kind,
    missionHandoff.kind,
  ]),
  id: z.uuid(),
});

/** Leaves the reason Mission Control refused a note where the one who sent it can read it. A refused note never comes back as anything else, so without the record nothing would say why. */
export interface NoteRefusals {
  /**
   * Writes the `refused-note` record `{ noteId, reason, issues }` of the note `envelope` is, in the `notes/` folder of the
   * session whose outbox holds `file`. Writes nothing when `envelope` is not a note whose id can name a record.
   */
  refuse(props: {
    file: string;
    envelope: unknown;
    reason: string;
    issues: QuestionIssue[];
  }): Promise<void>;
}

export class MailboxNoteRefusals implements NoteRefusals {
  private readonly mailboxRoot: string;

  constructor(props: z.input<typeof mailboxNoteRefusalsPropsSchema>) {
    this.mailboxRoot =
      mailboxNoteRefusalsPropsSchema.parse(props).config.mailboxRoot;
  }

  async refuse(props: {
    file: string;
    envelope: unknown;
    reason: string;
    issues: QuestionIssue[];
  }): Promise<void> {
    const note = deliveredNoteSchema.safeParse(props.envelope);

    if (!note.success) {
      return;
    }

    const record: RefusedNote = {
      noteId: note.data.id,
      reason: MailboxNoteRefusals.clip(props.reason || 'refused'),
      issues: props.issues
        .slice(0, refusalIssueLimit)
        .map(({ path: at, message }) =>
          MailboxNoteRefusals.clip(at === '' ? message : `${at}: ${message}`),
        ),
    };

    await InboxFile.replace(
      new SessionMailbox({
        root: this.mailboxRoot,
        sessionId: path.basename(path.dirname(path.dirname(props.file))),
      }).refusedNoteFile(note.data.id),
      JSON.stringify(record),
    );
  }

  /** The text cut to the refusal limit, dropping a character the cut would split in half. */
  private static clip(text: string): string {
    const cut = text.slice(0, refusalTextLimit);
    const last = cut.charCodeAt(cut.length - 1);
    const splitsPair =
      last >= 0xd800 && last <= 0xdbff && text.length > cut.length;

    return splitsPair ? cut.slice(0, -1) : cut;
  }
}
