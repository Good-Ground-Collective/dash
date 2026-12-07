import { readdir, readFile } from 'node:fs/promises';

import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { z } from 'zod';

export type CorpusEntry = {
  file: string;
  valid: boolean;
  json: unknown;
};

const fixtureCorpusProps = z.object({
  fixturesDirectory: z.instanceof(URL),
  schemasDirectory: z.instanceof(URL),
});

/** Reads `<fixturesDirectory>/<stem>/{valid,invalid}/*.json` and compiles `<schemasDirectory>/<stem>.json`, so Zod and the JSON Schema can be held to the same fixtures. */
export class FixtureCorpus {
  private readonly fixturesDirectory: URL;
  private readonly schemasDirectory: URL;

  constructor(props: z.input<typeof fixtureCorpusProps>) {
    const parsed = fixtureCorpusProps.parse(props);
    this.fixturesDirectory = parsed.fixturesDirectory;
    this.schemasDirectory = parsed.schemasDirectory;
  }

  async load(stem: string): Promise<CorpusEntry[]> {
    const entries: CorpusEntry[] = [];
    for (const valid of [true, false]) {
      const directory = new URL(
        `${stem}/${valid ? 'valid' : 'invalid'}/`,
        this.fixturesDirectory,
      );
      for (const file of (await readdir(directory)).sort()) {
        if (file.endsWith('.json')) {
          entries.push({
            file: `${valid ? 'valid' : 'invalid'}/${file}`,
            valid,
            json: z
              .unknown()
              .parse(
                JSON.parse(await readFile(new URL(file, directory), 'utf8')),
              ),
          });
        }
      }
    }

    return entries;
  }

  async compileJsonSchema(stem: string): Promise<ValidateFunction> {
    const ajv = new Ajv2020({ strict: true });
    addFormats.default(ajv);

    return ajv.compile(
      z
        .record(z.string(), z.unknown())
        .parse(
          JSON.parse(
            await readFile(
              new URL(`${stem}.json`, this.schemasDirectory),
              'utf8',
            ),
          ),
        ),
    );
  }
}
