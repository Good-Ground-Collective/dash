import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { FilePackageVersion } from '#src/services/package-version/package-version.js';

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'dash-hooks-version-'));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('FilePackageVersion', () => {
  it("reads this package's own version by default", async () => {
    const manifest = z
      .object({ version: z.string() })
      .parse(
        JSON.parse(
          await readFile(
            new URL('../../../../package.json', import.meta.url),
            'utf8',
          ),
        ),
      );

    expect(new FilePackageVersion().read()).toBe(manifest.version);
  });

  it.each([
    ['is not there', undefined],
    ['is not JSON', 'not json'],
    ['names no version', '{"name":"x"}'],
    ['names an empty version', '{"version":""}'],
  ])('has no version when the file %s', async (_case, contents) => {
    const file = path.join(directory, 'package.json');

    if (contents !== undefined) {
      await writeFile(file, contents);
    }

    expect(
      new FilePackageVersion({ packageFile: pathToFileURL(file) }).read(),
    ).toBeUndefined();
  });
});
