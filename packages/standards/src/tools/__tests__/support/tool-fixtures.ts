import type { ValidateFunction } from 'ajv/dist/2020.js';

import {
  type CorpusEntry,
  FixtureCorpus,
} from '#src/envelope/__tests__/support/fixture-corpus.js';
import type { RegisteredTool } from '#src/tools/registry.js';

/** Which side of a tool a fixture folder or schema file is for. */
export type ToolSide = 'input' | 'output';

/** Reads `fixtures/tools/<name>.<side>.v<major>/`, the JSON documents Zod and the JSON Schema must judge alike. */
export class ToolFixtures {
  private static readonly CORPUS = new FixtureCorpus({
    fixturesDirectory: new URL('../../../../fixtures/tools/', import.meta.url),
    schemasDirectory: new URL('../../../../schemas/tools/', import.meta.url),
  });

  static fileStem(definition: RegisteredTool, side: ToolSide): string {
    const major = definition.version.slice(0, definition.version.indexOf('.'));

    return `${definition.name}.${side}.v${major}`;
  }

  static load(
    definition: RegisteredTool,
    side: ToolSide,
  ): Promise<CorpusEntry[]> {
    return ToolFixtures.CORPUS.load(ToolFixtures.fileStem(definition, side));
  }

  static compileJsonSchema(
    definition: RegisteredTool,
    side: ToolSide,
  ): Promise<ValidateFunction> {
    return ToolFixtures.CORPUS.compileJsonSchema(
      ToolFixtures.fileStem(definition, side),
    );
  }
}
