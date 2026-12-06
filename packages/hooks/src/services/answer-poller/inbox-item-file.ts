import path from 'node:path';

import type { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';

import { InboxFile } from '#src/services/inbox-file/inbox-file.js';
import type {
  InboxEnvelope,
  PendingInboxItem,
} from '#src/services/mission-control-mailbox/inbox-exchange.js';

type ValidInboxItem = Extract<PendingInboxItem, { status: 'valid' }>;

/** Where an inbox item is written in its session's mailbox, and how. */
export class InboxItemFile {
  /**
   * The inbox path the item's envelope belongs at. Throws when the item's `fileName` or `sessionId` is not
   * its envelope's, so a name Mission Control sends can never put a file anywhere but where a reader looks.
   */
  static locate(mailbox: SessionMailbox, item: ValidInboxItem): string {
    const { envelope } = item;
    if (envelope.payload.sessionId !== item.sessionId) {
      throw new Error('the envelope belongs to another session');
    }

    const file = InboxItemFile.expected(mailbox, envelope);
    if (path.basename(file) !== item.fileName) {
      throw new Error('its name is not the one its envelope calls for');
    }
    return file;
  }

  /** A verdict supersedes the one before it for the same version; an answer or comment is written once. */
  static async write(file: string, envelope: InboxEnvelope): Promise<void> {
    const content = JSON.stringify(envelope);
    if (envelope.kind === 'artifact.status') {
      await InboxFile.replace(file, content);
    } else {
      await InboxFile.writeOnce(file, content);
    }
  }

  private static expected(
    mailbox: SessionMailbox,
    envelope: InboxEnvelope,
  ): string {
    switch (envelope.kind) {
      case 'agent.answer':
        return mailbox.answerFile(envelope.payload.questionId);
      case 'artifact.status':
        return mailbox.statusFile(
          envelope.payload.artifactId,
          envelope.payload.artifactVersion,
        );
      case 'artifact.comment':
        return mailbox.commentFile(envelope.id);
    }
  }
}
