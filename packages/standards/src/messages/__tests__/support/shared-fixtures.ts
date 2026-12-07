import type { ValidateFunction } from 'ajv/dist/2020.js';

import { FixtureCorpus } from '#src/envelope/__tests__/support/fixture-corpus.js';
import type { RegisteredMessage } from '#src/registry.js';

export type SharedFixture = {
  file: string;
  valid: boolean;
  message: unknown;
};

/** Reads `fixtures/<kind>.v<major>/`, the JSON messages the Zod tests and the Go tests both parse. */
export class SharedFixtures {
  static readonly FIXTURES_DIRECTORY = new URL(
    '../../../../fixtures/',
    import.meta.url,
  );

  static readonly SCHEMAS_DIRECTORY = new URL(
    '../../../../schemas/',
    import.meta.url,
  );

  private static readonly CORPUS = new FixtureCorpus({
    fixturesDirectory: SharedFixtures.FIXTURES_DIRECTORY,
    schemasDirectory: SharedFixtures.SCHEMAS_DIRECTORY,
  });

  static fileStem(definition: RegisteredMessage): string {
    const major = definition.version.slice(0, definition.version.indexOf('.'));

    return `${definition.kind}.v${major}`;
  }

  static async load(definition: RegisteredMessage): Promise<SharedFixture[]> {
    const entries = await SharedFixtures.CORPUS.load(
      SharedFixtures.fileStem(definition),
    );

    return entries.map(({ file, valid, json }) => ({
      file,
      valid,
      message: json,
    }));
  }

  /** Compiles the generated JSON Schema for a message, so tests can hold it to the same fixtures as Zod. */
  static compileJsonSchema(
    definition: RegisteredMessage,
  ): Promise<ValidateFunction> {
    return SharedFixtures.CORPUS.compileJsonSchema(
      SharedFixtures.fileStem(definition),
    );
  }
}
