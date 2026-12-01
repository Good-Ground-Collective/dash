import { readFileSync } from 'node:fs';

import { z } from 'zod';

import { RelayLock } from '#src/services/relay-lock/relay-lock.js';

const pidSchema = z.coerce.number().int().positive();

/**
 * A waiting sender's request that the running relay hand sending over. The bench daemon writes its
 * process ID beside `relay.pid` while it waits for the relay to let go, so a relay that keeps
 * finding new lines still yields within one poll. A request from a process that has exited, or
 * from this one, is ignored.
 */
export class RelayTakeover {
  static isRequested(takeoverPath: string): boolean {
    let text: string;
    try {
      text = readFileSync(takeoverPath, 'utf8');
    } catch {
      return false;
    }
    const requester = pidSchema.safeParse(text.trim());
    return (
      requester.success &&
      requester.data !== process.pid &&
      RelayLock.isAlive(requester.data)
    );
  }
}
