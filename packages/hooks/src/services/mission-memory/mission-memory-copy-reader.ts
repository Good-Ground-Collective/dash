import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import { missionMemoryCopySchema } from '#src/services/mission-memory/mission-memory-copy.js';
import type { MissionMemoryCopyRead } from '#src/services/mission-memory/mission-memory-copy-read.js';

const copyFileSchema = jsonLineSchema.pipe(missionMemoryCopySchema);

export const fileMissionMemoryCopyReaderPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  log: z.custom<HookLog>(),
});

export type FileMissionMemoryCopyReaderProps = z.input<
  typeof fileMissionMemoryCopyReaderPropsSchema
>;

/** Reads the copy of a mission's notes the bench daemon keeps. */
export interface MissionMemoryCopyReader {
  /** `name` is the scope key's name from `MissionScopeKey.name`. */
  read(name: string): Promise<MissionMemoryCopyRead>;
}

/** A `MissionMemoryCopyReader` over the bench daemon's `mission-memory/` folder. It never calls Dash. */
export class FileMissionMemoryCopyReader implements MissionMemoryCopyReader {
  private readonly directory: string;
  private readonly log: HookLog;

  constructor(props: FileMissionMemoryCopyReaderProps) {
    const valid = fileMissionMemoryCopyReaderPropsSchema.parse(props);

    this.directory = valid.config.missionMemoryDirectory;
    this.log = valid.log;
  }

  /** A file that cannot be read or does not parse is logged and counts as not fetched yet. */
  async read(name: string): Promise<MissionMemoryCopyRead> {
    const folder = await this.folder();

    if (folder !== 'present') {
      return {
        status: 'unavailable',
        reason: folder === 'absent' ? 'no-bench' : 'not-fetched-yet',
      };
    }

    const file = path.join(this.directory, `${name}.json`);
    let text: string;

    try {
      text = await readFile(file, 'utf8');
    } catch (cause) {
      if (!FileMissionMemoryCopyReader.isMissing(cause)) {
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

  /** Only a folder that is not there, or a path that is not a folder, means no bench. Another failure to look is logged and leaves the answer open: the bench may well be here. */
  private async folder(): Promise<'present' | 'absent' | 'unreadable'> {
    try {
      return (await stat(this.directory)).isDirectory() ? 'present' : 'absent';
    } catch (cause) {
      if (FileMissionMemoryCopyReader.isMissing(cause)) {
        return 'absent';
      }

      this.logUnreadable(cause);

      return 'unreadable';
    }
  }

  private logUnreadable(cause: unknown): void {
    this.log.failure({ event: 'mission-memory', cause, now: new Date() });
  }

  private static isMissing(cause: unknown): boolean {
    return cause instanceof Error && 'code' in cause && cause.code === 'ENOENT';
  }
}
