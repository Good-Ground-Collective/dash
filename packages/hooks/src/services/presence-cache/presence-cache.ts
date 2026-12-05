import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';

const presenceCachePropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  mailbox: z.instanceof(MissionControlMailbox),
});

export type PresenceCacheProps = z.input<typeof presenceCachePropsSchema>;

/** Keeps the owner's "I'm away" flag where the hooks can read it without asking Mission Control. */
export interface PresenceCache {
  refresh(): Promise<void>;
}

/**
 * A `PresenceCache` in `away.json` in the state directory, `{ away, updatedAt, fetchedAt }`:
 * `updatedAt` is when the owner last changed the flag, `null` if never, and `fetchedAt` is when the
 * relay last heard from Mission Control, so a reader can tell a stale answer. It asks with the
 * `ETag` it was last given, and a 304 only renews `fetchedAt`. The file is replaced atomically.
 */
export class FilePresenceCache implements PresenceCache {
  private readonly config: HooksConfig;
  private readonly mailbox: MissionControlMailbox;
  private etag: string | undefined;
  private reading: { away: boolean; updatedAt: string | null } | undefined;

  constructor(props: PresenceCacheProps) {
    const valid = presenceCachePropsSchema.parse(props);

    this.config = valid.config;
    this.mailbox = valid.mailbox;
  }

  /** Throws what `MissionControlMailbox.fetchPresence` throws; the cache keeps its last content. */
  async refresh(): Promise<void> {
    const result = await this.mailbox.fetchPresence(this.etag);

    if (result.status === 'changed') {
      this.etag = result.etag;
      this.reading = { away: result.away, updatedAt: result.updatedAt };
    }
    if (this.reading === undefined) {
      return;
    }

    await this.write({
      ...this.reading,
      fetchedAt: new Date().toISOString(),
    });
  }

  private async write(content: {
    away: boolean;
    updatedAt: string | null;
    fetchedAt: string;
  }): Promise<void> {
    const target = this.config.awayCachePath;
    const temporary = `${target}.${process.pid}.tmp`;

    await mkdir(path.dirname(target), { recursive: true });
    try {
      await writeFile(temporary, JSON.stringify(content), { mode: 0o600 });
      await rename(temporary, target);
    } catch (cause) {
      await rm(temporary, { force: true });
      throw cause;
    }
  }
}
