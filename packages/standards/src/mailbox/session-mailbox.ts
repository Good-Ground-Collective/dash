import path from 'node:path';

import { MailboxPathError } from '#src/mailbox/mailbox-errors.js';
import {
  type SessionMailboxProps,
  sessionMailboxPropsSchema,
} from '#src/mailbox/session-mailbox-props.js';

const fileIdPattern = /^[\w-]+$/;
const readerPattern = /^[a-z0-9-]+$/;
const sha256Pattern = /^[0-9a-f]{64}$/;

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

  /** The folder holding the content files an `agent.artifact` references, beside `outbox/` so forwarders globbing `outbox/*.json` never see them. */
  get artifactsDirectory(): string {
    return path.join(this.sessionDirectory, 'artifacts');
  }

  /** The folder where a boxed agent and the daemon exchange service requests and replies, beside `outbox/` so forwarders globbing `outbox/*.json` never see them. */
  get servicesDirectory(): string {
    return path.join(this.sessionDirectory, 'services');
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

  /** The file holding the `artifact.comment` with this envelope ID. */
  commentFile(envelopeId: string): string {
    return path.join(
      this.inboxDirectory,
      `${SessionMailbox.fileId(envelopeId)}.comment.json`,
    );
  }

  /** The file holding the verdict on one version of an artifact; a later verdict for the same version replaces it. */
  statusFile(artifactId: string, version: number): string {
    if (!Number.isInteger(version) || version < 1) {
      throw new MailboxPathError(
        `An artifact version is a positive integer: ${String(version)}`,
      );
    }

    return path.join(
      this.inboxDirectory,
      `${SessionMailbox.fileId(artifactId)}.v${version}.status.json`,
    );
  }

  /** The record Dash's refusal of one version of an artifact is written to, a dot-file in `artifacts/` so nothing reads it as content. */
  refusedArtifactFile(artifactId: string, version: number): string {
    if (!Number.isInteger(version) || version < 1) {
      throw new MailboxPathError(
        `An artifact version is a positive integer: ${String(version)}`,
      );
    }

    return path.join(
      this.artifactsDirectory,
      `.${SessionMailbox.fileId(artifactId)}.v${version}.refused.json`,
    );
  }

  /** The record Mission Control's refusal of one note is written to, a dot-file in `notes/` so nothing reads it as a note. It holds a `refused-note` contract record, `{ noteId, reason, issues }`. */
  refusedNoteFile(noteId: string): string {
    return path.join(
      this.sessionDirectory,
      'notes',
      `.${SessionMailbox.fileId(noteId)}.refused.json`,
    );
  }

  /** The file holding the `sandbox.service-request` with this envelope ID. */
  serviceRequestFile(requestId: string): string {
    return path.join(
      this.servicesDirectory,
      `${SessionMailbox.fileId(requestId)}.request.json`,
    );
  }

  /** The file holding the `sandbox.service-reply` to the request with this envelope ID. */
  serviceReplyFile(requestId: string): string {
    return path.join(
      this.servicesDirectory,
      `${SessionMailbox.fileId(requestId)}.reply.json`,
    );
  }

  /** The content file named by this lowercase hex digest. */
  artifactFile(sha256: string): string {
    if (!sha256Pattern.test(sha256)) {
      throw new MailboxPathError(
        `An artifact content file is named by 64 lowercase hex characters: ${JSON.stringify(sha256)}`,
      );
    }

    return path.join(this.artifactsDirectory, sha256);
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

  /** The folder holding one lease file per reader, beside the session folders; a session stem never contains `.`, so it can't be one. */
  static readersDirectory(root: string): string {
    return path.join(root, 'readers.d');
  }

  /** The lease file of the reader with this name, such as `hooks-relay` or `bench-daemon`. */
  static readerFile(root: string, reader: string): string {
    if (!readerPattern.test(reader)) {
      throw new MailboxPathError(
        `A reader name holds only lowercase letters, digits and "-": ${JSON.stringify(reader)}`,
      );
    }

    return path.join(SessionMailbox.readersDirectory(root), `${reader}.json`);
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
