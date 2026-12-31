import path from 'node:path';

import {
  agentReport,
  missionDecision,
  missionHandoff,
  missionObservation,
  missionProblem,
  type RefusedNote,
} from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { InboxFile } from '#src/services/inbox-file/inbox-file.js';
import { RefusalIssues } from '#src/services/question-refusals/refusal-issues.js';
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
    agentReport.kind,
  ]),
  id: z.uuid(),
});

/** Leaves the reason Mission Control refused a note or an agent report where the one who sent it can read it. A refused one never comes back as anything else, so without the record nothing would say why. */
export interface NoteRefusals {
  /**
   * Writes the `refused-note` record `{ noteId, reason, issues }` of the note or report `envelope` is, with its id as `noteId`, in the `notes/` folder of the
   * session whose outbox holds `file`. Writes nothing when `envelope` is neither a note nor a report whose id can name a record.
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
      reason: RefusalIssues.clip(props.reason || 'refused'),
      issues: RefusalIssues.of({
        reason: props.reason,
        issues: props.issues,
      }).map(({ path: at, message }) =>
        RefusalIssues.clip(at === '' ? message : `${at}: ${message}`),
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
}
