import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { NotAPluginFolderError } from '#src/run/errors.ts';
import { FsPluginFolders } from '#src/run/services/plugin-folders/fs-plugin-folders.ts';

describe('FsPluginFolders', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'plugin-folders-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const folder = async (name: string, manifests: string[]) => {
    const path = join(root, name);
    await mkdir(join(path, '.claude-plugin'), { recursive: true });
    for (const manifest of manifests) {
      await writeFile(join(path, '.claude-plugin', manifest), '{}');
    }
    return path;
  };

  it('takes folders that each hold one plugin', async () => {
    const paths = [
      await folder('one', ['plugin.json']),
      await folder('two', ['plugin.json']),
    ];

    await expect(
      new FsPluginFolders().assertSingle(paths),
    ).resolves.toBeUndefined();
  });

  it.each([
    ['a marketplace', ['marketplace.json']],
    [
      'a plugin that is also a marketplace',
      ['plugin.json', 'marketplace.json'],
    ],
    ['a folder of no plugin', []],
  ])('refuses %s', async (_name, manifests) => {
    const path = await folder('bad', manifests);

    await expect(new FsPluginFolders().assertSingle([path])).rejects.toThrow(
      NotAPluginFolderError,
    );
  });

  it('refuses a path with nothing at it', async () => {
    await expect(
      new FsPluginFolders().assertSingle([join(root, 'gone')]),
    ).rejects.toThrow(NotAPluginFolderError);
  });
});
