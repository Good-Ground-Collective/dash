import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';

const presenceFilePropsSchema = z.object({
  config: z.instanceof(HooksConfig),
});

export type PresenceFileProps = z.input<typeof presenceFilePropsSchema>;

const presenceFileContentSchema = z.object({
  away: z.boolean(),
  updatedAt: z.string().nullable(),
  fetchedAt: z.string(),
});

/** What `away.json` holds: the flag, when the owner last changed it, and when Mission Control last said so. */
export type PresenceFileContent = z.infer<typeof presenceFileContentSchema>;

/**
 * The `away.json` file in the state directory. Writing replaces it atomically (temporary file in
 * mode 0600, then rename), so a reader never sees a partial file.
 */
export class PresenceFile {
  private readonly config: HooksConfig;

  constructor(props: PresenceFileProps) {
    this.config = presenceFilePropsSchema.parse(props).config;
  }

  async write(content: PresenceFileContent): Promise<void> {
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

  /** The cached flag, or `undefined` when the file is missing or is not a presence file. */
  async read(): Promise<PresenceFileContent | undefined> {
    try {
      const parsed = presenceFileContentSchema.safeParse(
        JSON.parse(await readFile(this.config.awayCachePath, 'utf8')),
      );
      return parsed.success ? parsed.data : undefined;
    } catch {
      return undefined;
    }
  }
}
