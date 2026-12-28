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

/** The bench daemon's installed service, as it shows in a state directory. */
export class BenchService {
  /**
   * The signal is the daemon's own `bench-daemon.json`, which names its service file: a marker
   * whose service file is gone, or that can't be read, does not count.
   */
  static isInstalled(config: HooksConfig): boolean {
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
