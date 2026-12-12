import { readFileSync } from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import type { HeartbeatPayload } from '#src/services/heartbeat-mapper/heartbeat-plan.js';
import { TextTrimmer } from '#src/services/text-trimmer/text-trimmer.js';

type RunningPlugin = NonNullable<HeartbeatPayload['plugin']>;

const manifestSchema = z.object({ version: z.string().min(1) });

/**
 * Works out which plugin version a session runs from the folder Claude Code launched the hook
 * from, because Claude Code passes hooks no plugin version. The folder is
 * `.../cache/<marketplace>/<plugin>/<version>`: the plugin and its marketplace name the plugin,
 * and the last segment is the version. A last segment that is not a version, such as a commit
 * hash, defers to the folder's `.claude-plugin/plugin.json`. Anything unreadable gives nothing,
 * so the heartbeat simply leaves the plugin out.
 */
export class PluginVersionReader {
  static readonly VERSION_FOLDER = /^\d+\.\d+\.\d+(?:[-+].+)?$/;

  static describe(pluginRoot: string | undefined): RunningPlugin | undefined {
    if (pluginRoot === undefined || pluginRoot === '') {
      return undefined;
    }

    const segments = path
      .resolve(pluginRoot)
      .split(path.sep)
      .filter((segment) => segment !== '');
    const [cache, marketplace, plugin, folder] = segments.slice(-4);
    if (
      cache !== 'cache' ||
      marketplace === undefined ||
      plugin === undefined ||
      folder === undefined
    ) {
      return undefined;
    }

    const version = PluginVersionReader.VERSION_FOLDER.test(folder)
      ? folder
      : PluginVersionReader.manifestVersion(pluginRoot);
    const id = TextTrimmer.trim(`${plugin}@${marketplace}`, 200);
    const kept = version === undefined ? undefined : version.slice(0, 100);

    return id === undefined || kept === undefined
      ? undefined
      : { id, version: kept };
  }

  private static manifestVersion(pluginRoot: string): string | undefined {
    try {
      const manifest = path.join(pluginRoot, '.claude-plugin', 'plugin.json');
      const parsed = manifestSchema.safeParse(
        JSON.parse(readFileSync(manifest, 'utf8')),
      );
      return parsed.success ? parsed.data.version : undefined;
    } catch {
      return undefined;
    }
  }
}
