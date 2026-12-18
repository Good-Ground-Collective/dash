import { readFile } from 'node:fs/promises';

import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';
import { UnreadableMailboxFileError } from '#src/errors.js';
import type { OutboxSetAside } from '#src/services/mailbox-delivery/outbox-set-aside.js';
import type { WaitingEnvelope } from '#src/services/mailbox-delivery/waiting-artifacts.js';
import { MailboxOutbox } from '#src/services/mailbox-outbox/mailbox-outbox.js';

const waitingReaderPropsSchema = z.object({
  mailboxRoot: z.string(),
  outbox: z.custom<OutboxSetAside>(),
});

/** Reads the envelope files waiting in every session's outbox. A file that cannot be read or is not JSON is set aside and counted. */
export class WaitingReader {
  private readonly mailboxRoot: string;
  private readonly outbox: OutboxSetAside;

  constructor(props: z.input<typeof waitingReaderPropsSchema>) {
    const valid = waitingReaderPropsSchema.parse(props);

    this.mailboxRoot = valid.mailboxRoot;
    this.outbox = valid.outbox;
  }

  async files(): Promise<string[]> {
    return (await MailboxOutbox.waiting(this.mailboxRoot)).filter(
      (file) => !this.outbox.isStuck(file),
    );
  }

  async read(): Promise<{
    waiting: WaitingEnvelope[];
    setAside: number;
  }> {
    const waiting: WaitingEnvelope[] = [];
    let setAside = 0;

    for (const file of await this.files()) {
      let text: string;
      try {
        text = await readFile(file, 'utf8');
      } catch (cause) {
        if (
          cause instanceof Error &&
          'code' in cause &&
          cause.code === 'ENOENT'
        ) {
          continue;
        }
        if (
          await this.outbox.setAside(
            file,
            (movedTo) =>
              new UnreadableMailboxFileError({
                file,
                movedTo,
                reason: String(cause),
              }),
          )
        ) {
          setAside += 1;
        }
        continue;
      }
      const parsed = jsonLineSchema.safeParse(text);
      if (parsed.success) {
        waiting.push({ file, envelope: parsed.data });
      } else if (
        await this.outbox.setAside(
          file,
          (movedTo) => new UnreadableMailboxFileError({ file, movedTo }),
        )
      ) {
        setAside += 1;
      }
    }

    return { waiting, setAside };
  }
}
