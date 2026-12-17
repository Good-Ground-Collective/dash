import { rm } from 'node:fs/promises';

import { z } from 'zod';

import type { HookLog } from '#src/services/hook-log/hook-log.js';
import type { DecidedVerdict } from '#src/services/verdict-waiter/verdict-outcome.js';

const verdictFileRemovalPropsSchema = z.object({
  log: z.custom<HookLog>(),
  event: z.string().min(1).describe('The name a failure is logged under.'),
});

export type VerdictFileRemovalProps = z.input<
  typeof verdictFileRemovalPropsSchema
>;

/**
 * Removes the inbox verdict an agent has read. The forwarder owns a refusal record and removes it
 * when Dash later takes that version, so this never removes one.
 */
export class VerdictFileRemoval {
  private readonly log: HookLog;
  private readonly event: string;

  constructor(props: VerdictFileRemovalProps) {
    const valid = verdictFileRemovalPropsSchema.parse(props);

    this.log = valid.log;
    this.event = valid.event;
  }

  /** Call it once the reply that carries the verdict is built. A file that can't be removed is logged and never fails the call. */
  async afterReading(outcome: DecidedVerdict): Promise<void> {
    if (outcome.status === 'refused') {
      return;
    }

    try {
      await rm(outcome.file, { force: true });
    } catch (cause) {
      this.log.failure({ event: this.event, cause, now: new Date() });
    }
  }
}
