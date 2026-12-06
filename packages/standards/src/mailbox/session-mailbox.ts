import path from 'node:path';

import { MailboxPathError } from '#src/mailbox/mailbox-errors.js';
import {
  type SessionMailboxProps,
  sessionMailboxPropsSchema,
} from '#src/mailbox/session-mailbox-props.js';

const fileIdPattern = /^[\w-]+$/;

/** Where one session's mailbox lives: `outbox/` carries messages from the agent to Dash, `inbox/` carries answers back. */
export class SessionMailbox {
  readonly sessionDirectory: string;

  constructor(props: SessionMailboxProps) {
    const parsed = sessionMailboxPropsSchema.safeParse(props);

    if (!parsed.success) {
      throw new MailboxPathError(
        `Invalid session mailbox props: ${parsed.error.message}`,
      );
    }

    this.sessionDirectory = path.join(
      parsed.data.root,
      SessionMailbox.sessionStem(parsed.data.sessionId),
    );
  }

  get outboxDirectory(): string {
    return path.join(this.sessionDirectory, 'outbox');
  }

  get inboxDirectory(): string {
    return path.join(this.sessionDirectory, 'inbox');
  }

  get sessionDescriptorFile(): string {
    return path.join(this.sessionDirectory, 'session.json');
  }

  /** The file holding the envelope with this ID. */
  outboxFile(envelopeId: string): string {
    return path.join(
      this.outboxDirectory,
      `${SessionMailbox.fileId(envelopeId)}.json`,
    );
  }

  /** The file holding the answer to the question with this ID, computable from the ID alone. */
  answerFile(questionId: string): string {
    return path.join(
      this.inboxDirectory,
      `${SessionMailbox.fileId(questionId)}.answer.json`,
    );
  }

  /** The file holding the stop request with this envelope ID. */
  stopFile(envelopeId: string): string {
    return path.join(
      this.inboxDirectory,
      `${SessionMailbox.fileId(envelopeId)}.stop.json`,
    );
  }

  /**
   * The folder all sessions' mailboxes sit in: an absolute `AGENTIC_STATE_DIR`, else
   * `agentic` inside an absolute `XDG_STATE_HOME`, else `agentic` in `.local/state` under home.
   * Relative values are ignored, and macOS and Linux resolve it the same way.
   */
  static root(env: Record<string, string | undefined>, home: string): string {
    const override = env['AGENTIC_STATE_DIR'];
    const stateHome = env['XDG_STATE_HOME'];

    if (override?.startsWith('/')) {
      return override;
    }
    if (stateHome?.startsWith('/')) {
      return path.join(stateHome, 'agentic');
    }
    if (!home.startsWith('/')) {
      throw new MailboxPathError(
        'No mailbox root: set an absolute AGENTIC_STATE_DIR or XDG_STATE_HOME, or give an absolute home',
      );
    }

    return path.join(home, '.local', 'state', 'agentic');
  }

  /** The session ID with every character outside `[A-Za-z0-9_-]` replaced by `_`. */
  static sessionStem(sessionId: string): string {
    return sessionId.replaceAll(/[^\w-]/gu, '_');
  }

  private static fileId(id: string): string {
    if (!fileIdPattern.test(id)) {
      throw new MailboxPathError(
        `A mailbox file ID holds only letters, digits, "_" and "-": ${JSON.stringify(id)}`,
      );
    }

    return id;
  }
}
