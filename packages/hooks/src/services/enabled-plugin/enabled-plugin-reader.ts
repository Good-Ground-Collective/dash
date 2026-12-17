import { readFile } from 'node:fs/promises';

import { z } from 'zod';

import { ClaudeSettingsConfig } from '#src/config/claude-settings-config.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';

const enabledPluginReaderPropsSchema = z.object({
  settings: z.instanceof(ClaudeSettingsConfig),
  log: z.custom<HookLog>(),
});

export type EnabledPluginReaderProps = z.input<
  typeof enabledPluginReaderPropsSchema
>;

const enabledPluginsSchema = z.record(z.string(), z.json());

type EnabledPlugins = z.output<typeof enabledPluginsSchema>;

const settingsFileSchema = z.looseObject({
  enabledPlugins: enabledPluginsSchema.default({}),
});

/** Tells whether Claude Code has a plugin switched on, from the settings files that apply to a session. */
export class EnabledPluginReader {
  private readonly settings: ClaudeSettingsConfig;
  private readonly log: HookLog;

  constructor(props: EnabledPluginReaderProps) {
    const valid = enabledPluginReaderPropsSchema.parse(props);

    this.settings = valid.settings;
    this.log = valid.log;
  }

  /**
   * Whether a plugin called `name`, from any marketplace, is enabled. A later settings file
   * overrides an earlier one key by key, and a missing file is normal. A file that can't be read
   * or isn't settings JSON counts as "no", and is logged.
   */
  async isEnabled(props: {
    name: string;
    workingDirectory: string | undefined;
  }): Promise<boolean> {
    const plugins: EnabledPlugins = {};

    for (const file of this.settings.files(props.workingDirectory)) {
      try {
        Object.assign(plugins, await EnabledPluginReader.enabledPlugins(file));
      } catch (cause) {
        this.log.failure({ event: 'enabled-plugins', cause, now: new Date() });
        return false;
      }
    }

    return Object.entries(plugins).some(
      ([key, value]) => value === true && key.startsWith(`${props.name}@`),
    );
  }

  /** The plugins a settings file switches on or off; none when the file does not exist. */
  private static async enabledPlugins(file: string): Promise<EnabledPlugins> {
    let text: string;

    try {
      text = await readFile(file, 'utf8');
    } catch (cause) {
      if (
        cause instanceof Error &&
        'code' in cause &&
        (cause.code === 'ENOENT' || cause.code === 'ENOTDIR')
      ) {
        return {};
      }
      throw cause;
    }

    return settingsFileSchema.parse(JSON.parse(text)).enabledPlugins;
  }
}
