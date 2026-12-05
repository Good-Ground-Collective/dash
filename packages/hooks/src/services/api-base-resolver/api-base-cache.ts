import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { link, mkdir, rename, rm, writeFile } from 'node:fs/promises';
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
  /** `true` when this call created or replaced the entry, `false` when another process had already recorded the same switch. */
  write(entry: ApiBaseCacheEntry): Promise<boolean>;
}

/** `api-base.json` in the state directory, created or replaced atomically in mode 0600 like the other state files. */
export class FileApiBaseCache implements ApiBaseCache {
  private readonly cachePath: string;

  constructor(props: FileApiBaseCacheProps) {
    this.cachePath = fileApiBaseCachePropsSchema.parse(props).cachePath;
  }

  read(configured: string): string | undefined {
    const entry = this.readEntry();

    return entry?.configured === configured ? entry.resolved : undefined;
  }

  async write(entry: ApiBaseCacheEntry): Promise<boolean> {
    const temporary = `${this.cachePath}.${process.pid}.${randomUUID()}.tmp`;

    await mkdir(path.dirname(this.cachePath), {
      recursive: true,
      mode: 0o700,
    });
    try {
      await writeFile(temporary, JSON.stringify(entry), { mode: 0o600 });
      return await this.publish(temporary, entry.configured);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  /** Links `temporary` into place so only one process creates the entry; a stale or unreadable one is renamed over. */
  private async publish(
    temporary: string,
    configured: string,
  ): Promise<boolean> {
    try {
      await link(temporary, this.cachePath);
      return true;
    } catch (cause) {
      if (!(
        cause instanceof Error &&
        'code' in cause &&
        cause.code === 'EEXIST'
      )) {
        throw cause;
      }
    }
    if (this.readEntry()?.configured === configured) {
      return false;
    }
    await rename(temporary, this.cachePath);
    return true;
  }

  private readEntry(): ApiBaseCacheEntry | undefined {
    try {
      const parsed = jsonLineSchema
        .pipe(apiBaseCacheEntrySchema)
        .safeParse(readFileSync(this.cachePath, 'utf8'));

      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }
}
