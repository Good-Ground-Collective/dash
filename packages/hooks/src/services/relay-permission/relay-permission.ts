import { existsSync, readFileSync } from 'node:fs';

import { z } from 'zod';

import type { HooksConfig } from '#src/config/hooks-config.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';

const benchServiceSchema = jsonLineSchema.pipe(
  z.object({
    serviceUnit: z
      .string()
      .min(1)
      .describe("The path of the bench daemon's service file."),
  }),
);

/**
 * Whether this machine's hooks may send heartbeats themselves. On a bench with the daemon's service
 * installed the daemon is the only sender, because Mission Control keys a session by the key that
 * reports it; the relay then neither starts nor keeps sending, and heartbeats wait in the outbox
 * for the daemon, however long it is stopped. The signal is the daemon's own
 * `bench-daemon.json`, which names its service file: a marker whose service file is gone, or that
 * can't be read, does not count, so a daemon removed by hand never leaves heartbeats stranded.
 */
export class RelayPermission {
  static mayRelay(config: HooksConfig): boolean {
    return !RelayPermission.isBenchServiceInstalled(config);
  }

  private static isBenchServiceInstalled(config: HooksConfig): boolean {
    let text: string;
    try {
      text = readFileSync(config.benchServicePath, 'utf8');
    } catch {
      return false;
    }
    const marker = benchServiceSchema.safeParse(text);
    return marker.success && existsSync(marker.data.serviceUnit);
  }
}
