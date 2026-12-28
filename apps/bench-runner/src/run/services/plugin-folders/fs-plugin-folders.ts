import { access } from 'node:fs/promises';
import { join } from 'node:path';

import { NotAPluginFolderError } from '#src/run/errors.ts';
import type { PluginFolders } from '#src/run/services/plugin-folders/plugin-folders.ts';

/**
 * A folder holding a marketplace would load every plugin it lists, so only a folder with a
 * manifest of one plugin and none of a marketplace is taken.
 */
export class FsPluginFolders implements PluginFolders {
  async assertSingle(paths: string[]): Promise<void> {
    for (const path of paths) {
      const manifests = join(path, '.claude-plugin');
      const [plugin, marketplace] = await Promise.all(
        ['plugin.json', 'marketplace.json'].map((name) =>
          this.exists(join(manifests, name)),
        ),
      );
      if (!plugin || marketplace) {
        throw new NotAPluginFolderError(path);
      }
    }
  }

  private async exists(path: string): Promise<boolean> {
    try {
      await access(path);
      return true;
    } catch {
      return false;
    }
  }
}
