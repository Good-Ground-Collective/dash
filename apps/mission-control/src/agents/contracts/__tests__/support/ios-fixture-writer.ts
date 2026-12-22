import { access, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { format, resolveConfig } from 'prettier';
import { z } from 'zod';

import { IosFixtureDirectoryMissingError } from '#src/agents/contracts/__tests__/support/errors.ts';

type JsonValue = z.infer<ReturnType<typeof z.json>>;

/** Writes the golden JSON files the iOS app's tests decode, in `apps/ios/DashTests/NeedsYou/Fixtures`. A file is whatever Prettier makes of the value with keys sorted at every depth, so the same value always gives the same bytes. */
export class IosFixtureWriter {
  private static readonly DIRECTORY = fileURLToPath(
    new URL(
      '../../../../../../../apps/ios/DashTests/NeedsYou/Fixtures',
      import.meta.url,
    ),
  );

  /** Replaces every `*.json` in the fixtures directory with one file per entry of `fixtures`, named `<key>.json`. The directory must already exist. */
  static async replaceAll(fixtures: Map<string, JsonValue>): Promise<void> {
    try {
      await access(IosFixtureWriter.DIRECTORY);
    } catch (cause) {
      throw new IosFixtureDirectoryMissingError({
        directory: IosFixtureWriter.DIRECTORY,
        cause,
      });
    }

    for (const stale of await readdir(IosFixtureWriter.DIRECTORY)) {
      if (stale.endsWith('.json')) {
        await rm(path.join(IosFixtureWriter.DIRECTORY, stale));
      }
    }

    for (const [name, value] of fixtures) {
      await writeFile(
        path.join(IosFixtureWriter.DIRECTORY, `${name}.json`),
        await IosFixtureWriter.render(name, value),
      );
    }
  }

  private static async render(name: string, value: JsonValue): Promise<string> {
    const file = path.join(IosFixtureWriter.DIRECTORY, `${name}.json`);
    const config = await resolveConfig(file);

    return format(JSON.stringify(IosFixtureWriter.sortKeys(value)), {
      ...config,
      parser: 'json',
      plugins: [],
    });
  }

  private static sortKeys(value: JsonValue): JsonValue {
    const list = z.array(z.json()).safeParse(value);
    if (list.success) {
      return list.data.map((entry) => IosFixtureWriter.sortKeys(entry));
    }

    const object = z.record(z.string(), z.json()).safeParse(value);
    if (object.success) {
      return Object.fromEntries(
        Object.entries(object.data)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([key, entry]) => [key, IosFixtureWriter.sortKeys(entry)]),
      );
    }

    return value;
  }
}
