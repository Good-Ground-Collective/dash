import { readFile, rm } from 'node:fs/promises';

import type { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';

import { MailboxChanges } from '#src/services/mailbox-changes/mailbox-changes.js';
import type { ServiceOutcome } from '#src/services/tool-server/add-service/service-outcome.js';
import { serviceReplySchema } from '#src/services/tool-server/add-service/service-reply-schema.js';

/** Waits for the bench daemon's reply to one service request. A reply is deleted once it has been read. */
export class ServiceReplyWaiter {
  /** The outcome, or `queued` once `timeoutMs` has passed or `signal` is aborted. */
  async wait(props: {
    mailbox: SessionMailbox;
    requestId: string;
    timeoutMs: number;
    signal: AbortSignal | undefined;
  }): Promise<ServiceOutcome> {
    const outcome = await MailboxChanges.lookUntil({
      directory: props.mailbox.sessionDirectory,
      look: () => ServiceReplyWaiter.read(props),
      timeoutMs: props.timeoutMs,
      signal: props.signal,
    });

    return outcome ?? { status: 'queued' };
  }

  /** `undefined` while there is no reply file. */
  private static async read(props: {
    mailbox: SessionMailbox;
    requestId: string;
  }): Promise<ServiceOutcome | undefined> {
    const file = props.mailbox.serviceReplyFile(props.requestId);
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

    await rm(file, { force: true });
    const reply = serviceReplySchema.safeParse(text);

    if (!reply.success || reply.data.requestId !== props.requestId) {
      return { status: 'unreadable' };
    }

    return reply.data.outcome === 'started'
      ? { status: 'started', host: reply.data.host, port: reply.data.port }
      : {
          status: 'refused',
          reason: reply.data.reason,
          issues: reply.data.issues ?? [],
        };
  }
}
