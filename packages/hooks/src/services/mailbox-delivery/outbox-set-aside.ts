import { rename } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { UnreadableMailboxFileError } from '#src/errors.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';

const outboxSetAsidePropsSchema = z.object({ log: z.custom<HookLog>() });

/** Renames outbox files the relay can't or won't send to a dot-file ending `.bad`, which no later scan lists, and remembers the ones it could not rename so it stops trying them. */
export class OutboxSetAside {
  private readonly log: HookLog;
  private readonly stuck = new Set<string>();

  constructor(props: z.input<typeof outboxSetAsidePropsSchema>) {
    this.log = outboxSetAsidePropsSchema.parse(props).log;
  }

  /** Whether an earlier attempt to set the file aside failed, so this instance ignores it until it restarts. */
  isStuck(file: string): boolean {
    return this.stuck.has(file);
  }

  /** Renames the file aside and logs `describe(movedTo)`; `false` when the rename failed, which is logged and makes the file stuck. */
  async setAside(
    file: string,
    describe: (movedTo: string) => Error,
  ): Promise<boolean> {
    const movedTo = path.join(
      path.dirname(file),
      `.${path.basename(file)}.bad`,
    );
    try {
      await rename(file, movedTo);
    } catch (cause) {
      this.stuck.add(file);
      this.log.failure({
        event: 'relay',
        cause: new UnreadableMailboxFileError({
          file,
          movedTo,
          reason: String(cause),
        }),
        now: new Date(),
      });
      return false;
    }
    this.log.failure({
      event: 'relay',
      cause: describe(movedTo),
      now: new Date(),
    });
    return true;
  }
}
