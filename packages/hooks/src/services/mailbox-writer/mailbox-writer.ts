import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';

/** Puts one envelope into a session's mailbox outbox for the relay to forward. */
export interface MailboxWriter {
  /** Returns the file the envelope was published as. Its name is the envelope's `id`. */
  publish(props: {
    mailbox: SessionMailbox;
    envelope: { id: string };
  }): Promise<string>;
}

/**
 * A `MailboxWriter` on the local disk. The envelope is built under a dot-name in the outbox and
 * renamed into place, so the relay, which ignores dot-files, never reads a partial file.
 */
export class FileMailboxWriter implements MailboxWriter {
  async publish(props: {
    mailbox: SessionMailbox;
    envelope: { id: string };
  }): Promise<string> {
    const target = props.mailbox.outboxFile(props.envelope.id);
    const temporary = path.join(
      path.dirname(target),
      `.${path.basename(target)}.${process.pid}.tmp`,
    );

    await mkdir(path.dirname(target), { recursive: true });
    try {
      await writeFile(temporary, JSON.stringify(props.envelope), {
        mode: 0o600,
      });
      await rename(temporary, target);
    } catch (cause) {
      await rm(temporary, { force: true });
      throw cause;
    }

    return target;
  }
}
