import { mkdtempSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PluginVersionReader } from '#src/services/plugin-version-reader/plugin-version-reader.js';

let home: string;

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'plugin-version-reader-'));
});

afterEach(async () => {
  await rm(home, { recursive: true, force: true });
});

class Installs {
  static async at(folder: string, manifest?: string): Promise<string> {
    const root = path.join(
      home,
      'plugins',
      'cache',
      'dash',
      'dash-heartbeats',
      folder,
    );
    await mkdir(path.join(root, '.claude-plugin'), { recursive: true });
    if (manifest !== undefined) {
      await writeFile(
        path.join(root, '.claude-plugin', 'plugin.json'),
        manifest,
      );
    }
    return root;
  }
}

describe('PluginVersionReader', () => {
  it('takes the plugin and version from the folder Claude Code runs the hook from', async () => {
    const root = await Installs.at('1.20.0');

    expect(PluginVersionReader.describe(root)).toEqual({
      id: 'dash-heartbeats@dash',
      version: '1.20.0',
    });
  });

  it('prefers the folder name over a manifest that disagrees', async () => {
    const root = await Installs.at('1.20.0', '{"version":"9.9.9"}');

    expect(PluginVersionReader.describe(root)?.version).toBe('1.20.0');
  });

  it('reads the manifest when the folder is not named for a version', async () => {
    const root = await Installs.at('0a1b2c3d4e5f', '{"version":"1.19.2"}');

    expect(PluginVersionReader.describe(root)).toEqual({
      id: 'dash-heartbeats@dash',
      version: '1.19.2',
    });
  });

  it.each([
    ['no manifest', undefined],
    ['an unparseable manifest', '{nope'],
    ['a manifest without a version', '{"name":"dash-heartbeats"}'],
  ])(
    'leaves the plugin out for a hash folder with %s',
    async (_name, manifest) => {
      const root = await Installs.at('0a1b2c3d4e5f', manifest);

      expect(PluginVersionReader.describe(root)).toBeUndefined();
    },
  );

  it.each([undefined, '', '/opt/plugins/dash-heartbeats'])(
    'leaves the plugin out for the root %j',
    (root) => {
      expect(PluginVersionReader.describe(root)).toBeUndefined();
    },
  );
});
