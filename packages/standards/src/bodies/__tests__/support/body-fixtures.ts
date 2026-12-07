import type { ValidateFunction } from 'ajv/dist/2020.js';

import type { RegisteredBodyFormat } from '#src/bodies/registry.js';
import { FixtureCorpus } from '#src/envelope/__tests__/support/fixture-corpus.js';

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

  private static readonly CORPUS = new FixtureCorpus({
    fixturesDirectory: BodyFixtures.FIXTURES_DIRECTORY,
    schemasDirectory: BodyFixtures.SCHEMAS_DIRECTORY,
  });

  static fileStem(definition: RegisteredBodyFormat): string {
    const major = definition.version.slice(0, definition.version.indexOf('.'));

    return `${definition.name}.v${major}`;
  }

  static async load(definition: RegisteredBodyFormat): Promise<BodyFixture[]> {
    const entries = await BodyFixtures.CORPUS.load(
      BodyFixtures.fileStem(definition),
    );

    return entries.map(({ file, valid, json }) => ({
      file,
      valid,
      body: json,
    }));
  }

  static compileJsonSchema(
    definition: RegisteredBodyFormat,
  ): Promise<ValidateFunction> {
    return BodyFixtures.CORPUS.compileJsonSchema(
      BodyFixtures.fileStem(definition),
    );
  }
}
