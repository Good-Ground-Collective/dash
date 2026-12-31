import { readFileSync } from 'node:fs';

import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';

const filePackageVersionPropsSchema = z.object({
  packageFile: z
    .instanceof(URL)
    .default(() => new URL('../../../package.json', import.meta.url))
    .describe(
      "The `package.json` to read; by default this package's own, three folders above this module in both `src/` and `dist/`.",
    ),
});

const manifestSchema = jsonLineSchema.pipe(
  z.object({ version: z.string().min(1).max(100) }),
);

/** The version of the `dash-hooks` package that is running. */
export interface PackageVersion {
  /** `undefined` when it can't be read. */
  read(): string | undefined;
}

export class FilePackageVersion implements PackageVersion {
  private readonly packageFile: URL;

  constructor(props: z.input<typeof filePackageVersionPropsSchema> = {}) {
    this.packageFile = filePackageVersionPropsSchema.parse(props).packageFile;
  }

  read(): string | undefined {
    try {
      return manifestSchema.safeParse(readFileSync(this.packageFile, 'utf8'))
        .data?.version;
    } catch {
      return undefined;
    }
  }
}
