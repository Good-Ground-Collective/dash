import type { ValidateFunction } from 'ajv/dist/2020.js';

import {
  type CorpusEntry,
  FixtureCorpus,
} from '#src/envelope/__tests__/support/fixture-corpus.js';
import {
  type ContractDocument,
  contractDocumentSchema,
} from '#src/contracts/contract-document.js';
import type { RegisteredContract } from '#src/contracts/registry.js';

/** Reads `fixtures/contracts/<name>.v<major>/`, the JSON documents Zod and the JSON Schema must judge alike. */
export class ContractFixtures {
  private static readonly CORPUS = new FixtureCorpus({
    fixturesDirectory: new URL(
      '../../../../fixtures/contracts/',
      import.meta.url,
    ),
    schemasDirectory: new URL(
      '../../../../schemas/contracts/',
      import.meta.url,
    ),
  });

  static fileStem(definition: RegisteredContract): string {
    const major = definition.version.slice(0, definition.version.indexOf('.'));

    return `${definition.name}.v${major}`;
  }

  static load(definition: RegisteredContract): Promise<CorpusEntry[]> {
    return ContractFixtures.CORPUS.load(ContractFixtures.fileStem(definition));
  }

  /** The fixture at `<valid|invalid>/<name>.json` as a document. */
  static async document(
    definition: RegisteredContract,
    name: string,
  ): Promise<ContractDocument> {
    const fixtures = await ContractFixtures.load(definition);
    const entry = fixtures.find(({ file }) => file.endsWith(name));
    if (!entry) throw new Error(`missing fixture ${name}`);

    return contractDocumentSchema.parse(entry.json);
  }

  static compileJsonSchema(
    definition: RegisteredContract,
  ): Promise<ValidateFunction> {
    return ContractFixtures.CORPUS.compileJsonSchema(
      ContractFixtures.fileStem(definition),
    );
  }
}
