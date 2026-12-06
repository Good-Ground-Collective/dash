import type { Env } from 'markdown-it';
import { z } from 'zod';

const tallyKey = 'dashDiagrams';
const tallySchema = z.number().int().default(0);

/** Counts the diagrams a conversion draws, keeping the count in markdown-it's `env`, which is what the converter hands every rule for one render. A rule that is given no `env` counts nothing. */
export class DiagramTally {
  static start(): Env {
    return { [tallyKey]: 0 };
  }

  static count(env: Env | undefined): number {
    return tallySchema.parse(env?.[tallyKey]);
  }

  static add(env: Env | undefined): void {
    if (env !== undefined) {
      env[tallyKey] = DiagramTally.count(env) + 1;
    }
  }
}
