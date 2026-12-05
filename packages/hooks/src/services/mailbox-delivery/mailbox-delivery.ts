import { readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import {
  MailboxEnvelopeRejectedError,
  UnreadableMailboxFileError,
} from '#src/errors.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { MailboxOutbox } from '#src/services/mailbox-outbox/mailbox-outbox.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';

const mailboxDeliveryPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  mailbox: z.instanceof(MissionControlMailbox),
  log: z.custom<HookLog>(),
  batchSize: z.int().positive().max(100).default(100),
});

export type MailboxDeliveryProps = z.input<typeof mailboxDeliveryPropsSchema>;

interface WaitingEnvelope {
  file: string;
  envelope: unknown;
}

/**
 * Sends every session's mailbox outbox files to Mission Control, up to 100 envelopes a request, and
 * deletes each file once Mission Control has answered for it: `created`, `duplicate` or `invalid`, the
 * last logged first. A file that isn't JSON is renamed to a dot-file ending `.bad` and logged. When
 * Mission Control can't take a batch it throws and every file of that batch stays.
 */
export class MailboxDelivery {
  private readonly config: HooksConfig;
  private readonly mailbox: MissionControlMailbox;
  private readonly log: HookLog;
  private readonly batchSize: number;

  constructor(props: MailboxDeliveryProps) {
    const valid = mailboxDeliveryPropsSchema.parse(props);

    this.config = valid.config;
    this.mailbox = valid.mailbox;
    this.log = valid.log;
    this.batchSize = valid.batchSize;
  }

  /** Delivers everything currently waiting; `true` when it sent or set aside any file. Throws when Mission Control can't take a batch. */
  async deliverAll(): Promise<boolean> {
    const { waiting, setAside } = await this.readWaiting();

    let progressed = setAside > 0;
    for (let from = 0; from < waiting.length; from += this.batchSize) {
      await this.sendBatch(waiting.slice(from, from + this.batchSize));
      progressed = true;
    }
    return progressed;
  }

  /** Whether any envelope file is waiting in any session's outbox. */
  hasUndelivered(): Promise<boolean> {
    return MailboxOutbox.hasWaiting(this.config.mailboxRoot);
  }

  private async readWaiting(): Promise<{
    waiting: WaitingEnvelope[];
    setAside: number;
  }> {
    const waiting: WaitingEnvelope[] = [];
    let setAside = 0;

    for (const file of await MailboxOutbox.waiting(this.config.mailboxRoot)) {
      const text = await readFile(file, 'utf8').catch(() => undefined);
      if (text === undefined) {
        continue;
      }
      const parsed = jsonLineSchema.safeParse(text);
      if (parsed.success) {
        waiting.push({ file, envelope: parsed.data });
      } else if (await this.setAside(file)) {
        setAside += 1;
      }
    }

    return { waiting, setAside };
  }

  private async setAside(file: string): Promise<boolean> {
    const movedTo = path.join(
      path.dirname(file),
      `.${path.basename(file)}.bad`,
    );
    try {
      await rename(file, movedTo);
    } catch {
      return false;
    }
    this.log.failure({
      event: 'relay',
      cause: new UnreadableMailboxFileError({ file, movedTo }),
      now: new Date(),
    });
    return true;
  }

  private async sendBatch(batch: WaitingEnvelope[]): Promise<void> {
    const results = await this.mailbox.send(
      batch.map(({ envelope }) => envelope),
    );

    for (const [index, result] of results.entries()) {
      const file = batch[index]?.file ?? '';
      if (result.outcome === 'invalid') {
        this.log.failure({
          event: 'relay',
          cause: new MailboxEnvelopeRejectedError({
            file,
            reason: result.reason,
            issues: result.issues,
          }),
          now: new Date(),
        });
      }
      await rm(file, { force: true });
    }
  }
}
