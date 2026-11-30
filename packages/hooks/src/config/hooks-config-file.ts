import { readFile, stat } from 'node:fs/promises';

import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';
import {
  RelayConfigExposedError,
  RelayConfigInvalidError,
} from '#src/errors.js';

const hooksConfigFileSchema = jsonLineSchema.pipe(
  z.looseObject({
    apiUrl: z.string().optional(),
    apiKey: z.string().optional(),
    reporterName: z.string().optional(),
    tee: z
      .unknown()
      .optional()
      .describe(
        'The local metrics tee, read by `TeeConfig`. Absent means no tee runs.',
      ),
  }),
);

export type HooksConfigFileContents = z.output<typeof hooksConfigFileSchema>;

/** `hooks.json`: the relay's settings and the tee's, kept together. It holds secrets, so it is read only when owner-only. */
export class HooksConfigFile {
  /** The file's settings, `undefined` when it doesn't exist. Refuses a file group or others can read. */
  static async read(
    configPath: string,
  ): Promise<HooksConfigFileContents | undefined> {
    const stats = await stat(configPath).catch(() => undefined);
    if (stats === undefined) {
      return undefined;
    }
    if ((stats.mode & 0o077) !== 0) {
      throw new RelayConfigExposedError({ configPath, mode: stats.mode });
    }

    const parsed = hooksConfigFileSchema.safeParse(
      await readFile(configPath, 'utf8'),
    );
    if (!parsed.success) {
      throw new RelayConfigInvalidError({ configPath, fields: ['(file)'] });
    }
    return parsed.data;
  }
}
