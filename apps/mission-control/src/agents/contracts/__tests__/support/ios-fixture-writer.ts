import { access, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { format, resolveConfig } from 'prettier';
import { z } from 'zod';

import { IosFixtureDirectoryMissingError } from '#src/agents/contracts/__tests__/support/errors.ts';

type JsonValue = z.infer<ReturnType<typeof z.json>>;

/** A feature of the iOS app that has golden files, named as its folder in `apps/ios/DashTests` is. */
export type IosFixtureFeature = 'NeedsYou' | 'Objectives';

/** Writes the golden JSON files the iOS app's tests decode, in `apps/ios/DashTests/<feature>/Fixtures`. A file is whatever Prettier makes of the value with keys sorted at every depth, so the same value always gives the same bytes. */
export class IosFixtureWriter {
  private static readonly TESTS = fileURLToPath(
    new URL('../../../../../../../apps/ios/DashTests', import.meta.url),
  );

  /** Replaces every `*.json` in the feature's fixtures directory with one file per entry of `fixtures`, named `<key>.json`. The directory must already exist. */
  static async replaceAll(props: {
    feature: IosFixtureFeature;
    fixtures: Map<string, JsonValue>;
  }): Promise<void> {
    const directory = path.join(
      IosFixtureWriter.TESTS,
      props.feature,
      'Fixtures',
    );
    try {
      await access(directory);
    } catch (cause) {
      throw new IosFixtureDirectoryMissingError({ directory, cause });
    }

    for (const stale of await readdir(directory)) {
      if (stale.endsWith('.json')) {
        await rm(path.join(directory, stale));
      }
    }

    for (const [name, value] of props.fixtures) {
      const file = path.join(directory, `${name}.json`);
      await writeFile(file, await IosFixtureWriter.render(file, value));
    }
  }

  private static async render(file: string, value: JsonValue): Promise<string> {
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
