import { readFile } from 'node:fs/promises';

import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';

const awayFlagPropsSchema = z.object({
  cachePath: z
    .string()
    .startsWith('/')
    .describe('The presence cache file, `HooksConfig.awayCachePath`.'),
});

export type AwayFlagProps = z.input<typeof awayFlagPropsSchema>;

const awayCacheSchema = jsonLineSchema.pipe(
  z.looseObject({ away: z.boolean() }),
);

/** Reads the owner's "I'm away" flag from where the relay cached it. */
export interface AwayFlag {
  /** False when the cache is missing or unreadable: the hooks never assume the owner is away. */
  isAway(): Promise<boolean>;
}

/** An `AwayFlag` read from `away.json`, whichever of its renewals wrote it. */
export class FileAwayFlag implements AwayFlag {
  private readonly cachePath: string;

  constructor(props: AwayFlagProps) {
    this.cachePath = awayFlagPropsSchema.parse(props).cachePath;
  }

  async isAway(): Promise<boolean> {
    const text = await readFile(this.cachePath, 'utf8').catch(() => '');
    const parsed = awayCacheSchema.safeParse(text);

    return parsed.success && parsed.data.away;
  }
}
