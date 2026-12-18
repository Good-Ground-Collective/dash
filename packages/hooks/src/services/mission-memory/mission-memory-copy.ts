import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import {
  missionMemory,
  missionScopeKeySchema,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';

/** What the bench daemon keeps in `mission-memory/<name>.json`: the recall set and the answer it was fetched with. */
export const missionMemoryCopySchema = z.object({
  fetchedAt: z.iso.datetime(),
  scope: missionScopeKeySchema,
  etag: z.string(),
  memory: missionMemory.schema,
});

export type MissionMemoryCopy = z.output<typeof missionMemoryCopySchema>;

const copyFileSchema = jsonLineSchema.pipe(missionMemoryCopySchema);

/** The copy, or why there is none: no bench daemon on this machine, or no readable copy for the scope yet. */
export type MissionMemoryCopyRead =
  | { status: 'found'; copy: MissionMemoryCopy }
  | { status: 'unavailable'; reason: 'no-bench' | 'not-fetched-yet' };

export const fileMissionMemoryCopyPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  log: z.custom<HookLog>(),
});

export type FileMissionMemoryCopyProps = z.input<
  typeof fileMissionMemoryCopyPropsSchema
>;

/** Reads the copy of a mission's notes the bench daemon keeps. It never calls Dash. */
export class FileMissionMemoryCopy {
  private readonly directory: string;
  private readonly log: HookLog;

  constructor(props: FileMissionMemoryCopyProps) {
    const valid = fileMissionMemoryCopyPropsSchema.parse(props);

    this.directory = valid.config.missionMemoryDirectory;
    this.log = valid.log;
  }

  /** `name` is the scope key's name from `MissionScopeKey.name`. A file that cannot be read or does not parse is logged and counts as not fetched yet. */
  async read(name: string): Promise<MissionMemoryCopyRead> {
    if (!(await this.hasDirectory())) {
      return { status: 'unavailable', reason: 'no-bench' };
    }

    const file = path.join(this.directory, `${name}.json`);
    let text: string;

    try {
      text = await readFile(file, 'utf8');
    } catch (cause) {
      if (!FileMissionMemoryCopy.isMissing(cause)) {
        this.logUnreadable(cause);
      }

      return { status: 'unavailable', reason: 'not-fetched-yet' };
    }

    const parsed = copyFileSchema.safeParse(text);

    if (!parsed.success) {
      this.logUnreadable(parsed.error);

      return { status: 'unavailable', reason: 'not-fetched-yet' };
    }

    return { status: 'found', copy: parsed.data };
  }

  private async hasDirectory(): Promise<boolean> {
    const found = await stat(this.directory).catch(() => undefined);

    return found?.isDirectory() === true;
  }

  private logUnreadable(cause: unknown): void {
    this.log.failure({ event: 'mission-memory', cause, now: new Date() });
  }

  private static isMissing(cause: unknown): boolean {
    return cause instanceof Error && 'code' in cause && cause.code === 'ENOENT';
  }
}
