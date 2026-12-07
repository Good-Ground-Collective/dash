import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { readerLeaseSchema } from '#src/mailbox/reader-lease-schema.js';
import { SessionMailbox } from '#src/mailbox/session-mailbox.js';

/** The leases mailbox readers keep in the mailbox root, which a writer checks before it chooses the mailbox to ask a person. */
export class ReaderLeases {
  /**
   * Whether any reader's lease is still fresh at `now`. Expired leases, unparsable files, dot-files and
   * files that aren't `*.json` are ignored, and a missing `readers.d` means no reader.
   */
  static anyFresh(root: string, now: Date): boolean {
    const directory = SessionMailbox.readersDirectory(root);
    let names: string[];

    try {
      names = readdirSync(directory);
    } catch {
      return false;
    }

    return names
      .filter((name) => !name.startsWith('.') && name.endsWith('.json'))
      .some((name) => ReaderLeases.isFresh(path.join(directory, name), now));
  }

  private static isFresh(file: string, now: Date): boolean {
    try {
      const lease = readerLeaseSchema.safeParse(
        JSON.parse(readFileSync(file, 'utf8')),
      );

      return lease.success && Date.parse(lease.data.expiresAt) > now.getTime();
    } catch {
      return false;
    }
  }
}
