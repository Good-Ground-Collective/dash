import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { format, resolveConfig } from 'prettier';
import { z } from 'zod';

import { bodyFormatRegistry } from '#src/bodies/registry.js';
import { contractRegistry } from '#src/contracts/registry.js';
import { messageRegistry } from '#src/registry.js';

type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

type Output = {
  directory: string;
  name: string;
  schema: z.ZodType;
};

/** Writes `schemas/<kind>.v<major>.json` for every message in the registry, `schemas/bodies/<name>.v<major>.json` for every body format and `schemas/contracts/<name>.v<major>.json` for every contract, replacing what was there. */
class JsonSchemaGenerator {
  static readonly OUTPUT_DIRECTORY = fileURLToPath(
    new URL('../schemas', import.meta.url),
  );

  static readonly BODIES_DIRECTORY = path.join(
    JsonSchemaGenerator.OUTPUT_DIRECTORY,
    'bodies',
  );

  static readonly CONTRACTS_DIRECTORY = path.join(
    JsonSchemaGenerator.OUTPUT_DIRECTORY,
    'contracts',
  );

  static async writeAll(): Promise<void> {
    const outputs: Output[] = [
      ...messageRegistry.map((definition) => ({
        directory: JsonSchemaGenerator.OUTPUT_DIRECTORY,
        name: `${definition.kind}.v${JsonSchemaGenerator.major(definition.version)}.json`,
        schema: definition.schema,
      })),
      ...bodyFormatRegistry.map((definition) => ({
        directory: JsonSchemaGenerator.BODIES_DIRECTORY,
        name: `${definition.name}.v${JsonSchemaGenerator.major(definition.version)}.json`,
        schema: definition.schema,
      })),
      ...contractRegistry.map((definition) => ({
        directory: JsonSchemaGenerator.CONTRACTS_DIRECTORY,
        name: `${definition.name}.v${JsonSchemaGenerator.major(definition.version)}.json`,
        schema: definition.schema,
      })),
    ];

    const files = new Map<string, string>();
    for (const output of outputs) {
      files.set(
        path.join(output.directory, output.name),
        await JsonSchemaGenerator.render(output),
      );
    }

    for (const directory of [
      JsonSchemaGenerator.OUTPUT_DIRECTORY,
      JsonSchemaGenerator.BODIES_DIRECTORY,
      JsonSchemaGenerator.CONTRACTS_DIRECTORY,
    ]) {
      await mkdir(directory, { recursive: true });
      for (const stale of await readdir(directory)) {
        const file = path.join(directory, stale);
        if (stale.endsWith('.json') && !files.has(file)) {
          await rm(file);
        }
      }
    }

    for (const [file, contents] of files) {
      await writeFile(file, contents);
    }
  }

  static major(version: string): string {
    return version.slice(0, version.indexOf('.'));
  }

  /** Keys are sorted at every depth, so the output depends only on what the schema says. */
  static async render(output: Output): Promise<string> {
    const jsonSchema = z.toJSONSchema(output.schema, {
      target: 'draft-2020-12',
      io: 'input',
    });

    const keys = new Set<string>();
    JSON.stringify(jsonSchema, (key: string, value: JsonValue) => {
      keys.add(key);

      return value;
    });

    const config = await resolveConfig(
      path.join(output.directory, output.name),
    );

    return format(JSON.stringify(jsonSchema, [...keys].sort()), {
      ...config,
      parser: 'json',
    });
  }
}

await JsonSchemaGenerator.writeAll();
