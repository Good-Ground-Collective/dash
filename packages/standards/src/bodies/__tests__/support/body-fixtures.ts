import { readdir, readFile } from 'node:fs/promises';

import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { z } from 'zod';

import type { RegisteredBodyFormat } from '#src/bodies/registry.js';

export type BodyFixture = {
  file: string;
  valid: boolean;
  body: unknown;
};

/** Reads `fixtures/bodies/<name>.v<major>/`, the JSON bodies Zod and the JSON Schema must judge alike. */
export class BodyFixtures {
  static readonly FIXTURES_DIRECTORY = new URL(
    '../../../../fixtures/bodies/',
    import.meta.url,
  );

  static readonly SCHEMAS_DIRECTORY = new URL(
    '../../../../schemas/bodies/',
    import.meta.url,
  );

  static fileStem(definition: RegisteredBodyFormat): string {
    const major = definition.version.slice(0, definition.version.indexOf('.'));

    return `${definition.name}.v${major}`;
  }

  static async load(definition: RegisteredBodyFormat): Promise<BodyFixture[]> {
    const fixtures: BodyFixture[] = [];
    for (const valid of [true, false]) {
      const directory = new URL(
        `${BodyFixtures.fileStem(definition)}/${valid ? 'valid' : 'invalid'}/`,
        BodyFixtures.FIXTURES_DIRECTORY,
      );
      for (const file of (await readdir(directory)).sort()) {
        if (file.endsWith('.json')) {
          fixtures.push({
            file: `${valid ? 'valid' : 'invalid'}/${file}`,
            valid,
            body: z
              .unknown()
              .parse(
                JSON.parse(await readFile(new URL(file, directory), 'utf8')),
              ),
          });
        }
      }
    }

    return fixtures;
  }

  static async compileJsonSchema(
    definition: RegisteredBodyFormat,
  ): Promise<ValidateFunction> {
    const ajv = new Ajv2020({ strict: true });
    addFormats.default(ajv);

    return ajv.compile(
      z
        .record(z.string(), z.unknown())
        .parse(
          JSON.parse(
            await readFile(
              new URL(
                `${BodyFixtures.fileStem(definition)}.json`,
                BodyFixtures.SCHEMAS_DIRECTORY,
              ),
              'utf8',
            ),
          ),
        ),
    );
  }
}
