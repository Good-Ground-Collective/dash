import { z } from 'zod';

import { MailboxChanges } from '#src/services/mailbox-changes/mailbox-changes.js';
import type {
  VerdictOutcome,
  VerdictTarget,
} from '#src/services/verdict-waiter/verdict-outcome.js';
import { VerdictReader } from '#src/services/verdict-waiter/verdict-reader.js';

const verdictWaiterPropsSchema = z.object({
  pollIntervalMs: z
    .int()
    .positive()
    .default(1_000)
    .describe(
      'How often to look when the file-system watch reports nothing, since a watch can miss events, and cannot be set up before the session folder exists.',
    ),
});

export type VerdictWaiterProps = z.input<typeof verdictWaiterPropsSchema>;

/** Waits for Dash to decide about one version of an artifact: its verdict, a record that it refused the version, or the time limit. */
export interface VerdictWaiter {
  wait(
    props: VerdictTarget & {
      timeoutMs: number;
      signal?: AbortSignal | undefined;
    },
  ): Promise<VerdictOutcome>;
}

/**
 * A `VerdictWaiter` that watches the session's folder and looks again every poll interval. It looks
 * once more after the time limit has passed, so a verdict that arrived during the last wait is
 * found, and it never deletes a file.
 */
export class MailboxVerdictWaiter implements VerdictWaiter {
  private readonly pollIntervalMs: number;

  constructor(props: VerdictWaiterProps = {}) {
    this.pollIntervalMs = verdictWaiterPropsSchema.parse(props).pollIntervalMs;
  }

  async wait(
    props: VerdictTarget & {
      timeoutMs: number;
      signal?: AbortSignal | undefined;
    },
  ): Promise<VerdictOutcome> {
    const deadline = Date.now() + props.timeoutMs;
    const changes = new MailboxChanges(props.mailbox.sessionDirectory);

    try {
      for (;;) {
        const { decided, unusableFiles } = await VerdictReader.look(props);
        if (decided !== undefined) {
          return decided;
        }
        if (props.signal?.aborted === true) {
          return { status: 'cancelled' };
        }

        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          return { status: 'timed-out', unusableFiles };
        }

        await changes.next({
          withinMs: Math.min(this.pollIntervalMs, remaining),
          signal: props.signal,
        });
      }
    } finally {
      changes.close();
    }
  }

  /** How long a caller waits for a verdict unless it is told otherwise. Most verdicts come in under ten seconds. */
  static readonly LIMIT_MS = 20_000;
}
