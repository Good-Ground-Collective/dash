import { readFileSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';
import { MovedMissionControl } from '#src/services/api-base-resolver/moved-mission-control.js';

const apiBaseCacheEntrySchema = z.object({
  configured: z
    .string()
    .describe('The `apiUrl` the person configured when the switch was made.'),
  resolved: z.literal(MovedMissionControl.CURRENT_BASE),
  at: z.iso.datetime(),
});

export type ApiBaseCacheEntry = z.infer<typeof apiBaseCacheEntrySchema>;

const fileApiBaseCachePropsSchema = z.object({
  cachePath: z.string().min(1),
});

export type FileApiBaseCacheProps = z.input<typeof fileApiBaseCachePropsSchema>;

/** Remembers which address Mission Control moved to, so only the first process to notice has to ask. */
export interface ApiBaseCache {
  /** The address chosen for exactly this configured `apiUrl`, or `undefined` when none was or the file is unusable. */
  read(configured: string): string | undefined;
  write(entry: ApiBaseCacheEntry): Promise<void>;
}

/** `api-base.json` in the state directory, replaced atomically in mode 0600 like the other state files. */
export class FileApiBaseCache implements ApiBaseCache {
  private readonly cachePath: string;

  constructor(props: FileApiBaseCacheProps) {
    this.cachePath = fileApiBaseCachePropsSchema.parse(props).cachePath;
  }

  read(configured: string): string | undefined {
    try {
      const parsed = jsonLineSchema
        .pipe(apiBaseCacheEntrySchema)
        .safeParse(readFileSync(this.cachePath, 'utf8'));

      return parsed.success && parsed.data.configured === configured
        ? parsed.data.resolved
        : undefined;
    } catch {
      return undefined;
    }
  }

  async write(entry: ApiBaseCacheEntry): Promise<void> {
    const temporary = `${this.cachePath}.${process.pid}.tmp`;

    await mkdir(path.dirname(this.cachePath), {
      recursive: true,
      mode: 0o700,
    });
    try {
      await writeFile(temporary, JSON.stringify(entry), { mode: 0o600 });
      await rename(temporary, this.cachePath);
    } catch (cause) {
      await rm(temporary, { force: true });
      throw cause;
    }
  }
}
