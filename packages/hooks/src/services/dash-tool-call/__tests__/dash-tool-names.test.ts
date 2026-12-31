import { access, constants, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ClaudeCodeFixtures } from '#src/__tests__/support/claude-code-fixtures/claude-code-fixtures.js';
import { DashToolNames } from '#src/services/dash-tool-call/dash-tool-names.js';

const hooksFileSchema = z.object({
  hooks: z.object({
    PreToolUse: z.array(z.object({ matcher: z.string() })),
  }),
});

const pluginManifestSchema = z.object({ name: z.string() });

const mcpFileSchema = z.object({
  mcpServers: z.record(
    z.string(),
    z.object({ command: z.string(), alwaysLoad: z.boolean().optional() }),
  ),
});

/** Reads the files of the dash-heartbeats plugin that declare its tool server. */
class PluginToolServer {
  static readonly DIRECTORY = new URL(
    '../../../../../../plugins/dash-heartbeats/',
    import.meta.url,
  );

  static async name(): Promise<string> {
    const manifest = await PluginToolServer.read(
      '.claude-plugin/plugin.json',
      pluginManifestSchema,
    );
    return manifest.name;
  }

  static async servers(): Promise<
    z.output<typeof mcpFileSchema>['mcpServers']
  > {
    const file = await PluginToolServer.read('.mcp.json', mcpFileSchema);
    return file.mcpServers;
  }

  private static async read<T extends z.ZodType>(
    file: string,
    schema: T,
  ): Promise<z.output<T>> {
    const url = new URL(file, PluginToolServer.DIRECTORY);
    return schema.parse(JSON.parse(await readFile(url, 'utf8')));
  }
}

const registrations = [
  ['the npm package', '../../../../hooks/hooks.json'],
  [
    'the Claude Code plugin',
    '../../../../../../plugins/dash-heartbeats/hooks/hooks.json',
  ],
] as const;

describe('DashToolNames', () => {
  it('lists the seven Dash tools as Claude Code names them for the plugin', () => {
    expect(DashToolNames.ALL).toEqual([
      'mcp__plugin_dash-heartbeats_dash__ask_human',
      'mcp__plugin_dash-heartbeats_dash__get_answer',
      'mcp__plugin_dash-heartbeats_dash__publish_artifact',
      'mcp__plugin_dash-heartbeats_dash__remember',
      'mcp__plugin_dash-heartbeats_dash__recall',
      'mcp__plugin_dash-heartbeats_dash__add_service',
      'mcp__plugin_dash-heartbeats_dash__report_issue',
    ]);
  });

  it('names the tool and the server the way Claude Code recorded them', () => {
    const recorded = ClaudeCodeFixtures.payload(
      ClaudeCodeFixtures.MAIN_ASK_HUMAN,
    );

    expect(recorded['tool_name']).toBe(DashToolNames.ASK_HUMAN);
    expect(recorded['mcp_server']).toEqual(DashToolNames.PLUGIN_SERVER);
  });

  it.each(registrations)(
    'is what the one PreToolUse matcher names besides AskUserQuestion, in %s',
    async (_name, file) => {
      const { hooks } = hooksFileSchema.parse(
        JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8')),
      );

      expect(hooks.PreToolUse.map(({ matcher }) => matcher)).toEqual([
        ['AskUserQuestion', ...DashToolNames.ALL].join('|'),
      ]);
    },
  );
});

describe('the dash-heartbeats plugin tool server', () => {
  it('is registered once, as dash, and Claude Code waits for it at startup', async () => {
    const servers = await PluginToolServer.servers();

    expect(Object.keys(servers)).toEqual(['dash']);
    expect(servers['dash']?.alwaysLoad).toBe(true);
  });

  it('starts through the tool launcher, which can be run', async () => {
    const command = (await PluginToolServer.servers())['dash']?.command ?? '';
    const launcher = command.replace(
      '${CLAUDE_PLUGIN_ROOT}',
      fileURLToPath(PluginToolServer.DIRECTORY),
    );

    expect(command).toBe('${CLAUDE_PLUGIN_ROOT}/scripts/dash-mcp.sh');
    await expect(access(launcher, constants.X_OK)).resolves.toBeUndefined();
  });

  it('names its tools after the plugin and the server key', async () => {
    const [key] = Object.keys(await PluginToolServer.servers());
    const prefix = `mcp__plugin_${await PluginToolServer.name()}_${key}__`;

    expect(
      DashToolNames.ALL.filter((tool) => !tool.startsWith(prefix)),
    ).toEqual([]);
  });
});
