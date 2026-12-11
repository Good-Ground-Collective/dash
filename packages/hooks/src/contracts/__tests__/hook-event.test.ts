import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  PluginLauncherSandbox,
  pluginRoot,
} from '#src/__tests__/support/plugin-launcher-sandbox.js';
import { hookCommands } from '#src/contracts/hook-event.js';

const hooksFileSchema = z.object({
  hooks: z.record(
    z.string(),
    z.array(
      z.object({
        matcher: z.string().optional(),
        hooks: z.array(
          z.object({
            type: z.literal('command'),
            command: z.string(),
            args: z.array(z.string()),
            timeout: z.number(),
            async: z.boolean().optional(),
          }),
        ),
      }),
    ),
  ),
});

const versionSchema = z
  .string()
  .regex(/^\d+\.\d+\.\d+$/)
  .transform((version) => version.split('.').map(Number));

const pluginManifestSchema = z.object({ version: versionSchema });

const pluginPackageSchema = z.object({
  dependencies: z.object({
    '@good-ground-collective/dash-hooks': z
      .string()
      .regex(/^\^\d+\.\d+\.\d+$/)
      .transform((range) => range.slice(1))
      .pipe(versionSchema),
  }),
});

/**
 * The dash-heartbeats plugin's own version and the dash-hooks version it pins. Claude Code keeps
 * an installed plugin on its cached copy until `plugin.json`'s version changes, so a raised pin
 * only reaches users alongside a version bump.
 */
class DashHeartbeatsPlugin {
  static readonly DIRECTORY = new URL(
    '../../../../../plugins/dash-heartbeats/',
    import.meta.url,
  );

  static async version(): Promise<number[]> {
    const manifest = await DashHeartbeatsPlugin.read(
      '.claude-plugin/plugin.json',
      pluginManifestSchema,
    );
    return manifest.version;
  }

  static async pinnedHooksVersion(): Promise<number[]> {
    const pkg = await DashHeartbeatsPlugin.read(
      'package.json',
      pluginPackageSchema,
    );
    return pkg.dependencies['@good-ground-collective/dash-hooks'];
  }

  private static async read<T extends z.ZodType>(
    file: string,
    schema: T,
  ): Promise<z.output<T>> {
    const url = new URL(file, DashHeartbeatsPlugin.DIRECTORY);
    return schema.parse(JSON.parse(await readFile(url, 'utf8')));
  }
}

const claudeCodeCommands = Object.entries(hookCommands);

class Registrations {
  static readonly CODEX = new URL(
    '../../../hooks/codex-hooks.json',
    import.meta.url,
  );
  static readonly PACKAGE = new URL(
    '../../../hooks/hooks.json',
    import.meta.url,
  );
  static readonly PLUGIN = new URL(
    '../../../../../plugins/dash-heartbeats/hooks/hooks.json',
    import.meta.url,
  );

  /** Each handler in the Codex config, whose command is one string with no `args`. */
  static async codex(): Promise<
    { event: string; matcher: string | undefined; command: string }[]
  > {
    const { hooks } = codexFileSchema.parse(
      JSON.parse(await readFile(Registrations.CODEX, 'utf8')),
    );
    return Object.entries(hooks).flatMap(([event, groups]) =>
      groups.flatMap((group) =>
        group.hooks.map((handler) => ({
          event,
          matcher: group.matcher,
          command: handler.command,
        })),
      ),
    );
  }

  /** Each registered event with its matcher and the dash-hooks subcommand it runs. */
  static async read(file: URL): Promise<{
    command: string;
    entries: string[];
    invocations: { command: string; args: string[] }[];
    handlers: Map<string, { timeout: number; async: boolean }>;
  }> {
    const { hooks } = hooksFileSchema.parse(
      JSON.parse(await readFile(file, 'utf8')),
    );
    const handlers = Object.entries(hooks).flatMap(([event, groups]) =>
      groups.flatMap((group) =>
        group.hooks.map((handler) => ({
          event,
          matcher: group.matcher ?? '*',
          handler,
        })),
      ),
    );

    return {
      command: [
        ...new Set(handlers.map(({ handler }) => handler.command)),
      ].join(','),
      entries: handlers
        .map(
          ({ event, matcher, handler }) =>
            `${event} ${matcher} ${handler.args.join(' ')}`,
        )
        .sort(),
      invocations: handlers.map(({ handler }) => handler),
      handlers: new Map(
        handlers.map(({ handler }) => [
          handler.args.join(' '),
          { timeout: handler.timeout, async: handler.async === true },
        ]),
      ),
    };
  }
}

const codexFileSchema = z.object({
  hooks: z.record(
    z.string(),
    z.array(
      z.object({
        matcher: z.string().optional(),
        hooks: z.array(
          z.object({ type: z.literal('command'), command: z.string() }),
        ),
      }),
    ),
  ),
});

/**
 * Runs registered hook commands the way Claude Code runs a command hook with `args`: `command` is
 * spawned directly with `args` as its argument vector, no shell, after `${CLAUDE_PLUGIN_ROOT}` is
 * substituted. A stub `dash-hooks` records the arguments it receives, and a stub `npm` keeps the
 * launcher off the network.
 */
class ExecForm {
  private readonly sandbox = new PluginLauncherSandbox();

  /** A `dash-hooks` stub on `PATH`, and one already installed in the plugin's data directory at the pinned version, freshly refreshed. */
  async prepare(): Promise<void> {
    await this.sandbox.prepare();
    await this.sandbox.installDashHooks(await this.sandbox.pinnedVersion());
    await this.sandbox.stampAged(0);
  }

  async run(invocation: { command: string; args: string[] }): Promise<void> {
    await promisify(execFile)(
      invocation.command.replaceAll('${CLAUDE_PLUGIN_ROOT}', pluginRoot),
      invocation.args,
      { env: await this.sandbox.environment() },
    );
  }

  async received(): Promise<string[]> {
    return this.sandbox.received();
  }

  async remove(): Promise<void> {
    await this.sandbox.remove();
  }
}

const [npmRegistration, pluginRegistration] = await Promise.all([
  Registrations.read(Registrations.PACKAGE),
  Registrations.read(Registrations.PLUGIN),
]);

const registrations = [
  ['the npm package', npmRegistration],
  ['the Claude Code plugin', pluginRegistration],
] as const;

const registeredInvocations = registrations.flatMap(([name, { invocations }]) =>
  invocations.map(
    (invocation) => [invocation.args.join(' '), name, invocation] as const,
  ),
);

describe('hook registration', () => {
  it('registers every event dash-hooks handles, each with its own subcommand', () => {
    const { command, entries } = npmRegistration;

    expect(command).toBe('dash-hooks');
    expect(entries.map((entry) => entry.split(' ')[0]).sort()).toEqual(
      claudeCodeCommands.map(([, event]) => event).sort(),
    );
    for (const [subcommand, event] of claudeCodeCommands) {
      expect(
        entries.some(
          (entry) =>
            entry.startsWith(`${event} `) && entry.endsWith(` ${subcommand}`),
        ),
      ).toBe(true);
    }
  });

  it('registers the same events and matchers in the Claude Code plugin', () => {
    expect(pluginRegistration.command).toBe(
      '${CLAUDE_PLUGIN_ROOT}/scripts/dash-hooks.sh',
    );
    expect(pluginRegistration.entries).toEqual(npmRegistration.entries);
  });
});

describe('Claude Code permission request registration', () => {
  it.each(registrations)(
    'gives PermissionRequest a 960-second timeout, 15 minutes of waiting and the withdraw margin, in %s',
    (_name, { handlers }) => {
      expect(handlers.get('permission-request')).toEqual({
        timeout: 960,
        async: false,
      });
    },
  );

  it.each(registrations)(
    'runs PostToolUse and PostToolUseFailure in the background in %s, so a tool that ran closes its ask without slowing the agent',
    (_name, { handlers }) => {
      expect(handlers.get('post-tool-use')?.async).toBe(true);
      expect(handlers.get('post-tool-use-failure')?.async).toBe(true);
    },
  );
});

describe('Codex hook registration', () => {
  const codexEvents = [
    'PermissionRequest',
    'PostToolUse',
    'PreToolUse',
    'SessionEnd',
    'SessionStart',
    'Stop',
    'SubagentStart',
    'SubagentStop',
    'UserPromptSubmit',
  ];

  it('registers each event Codex sends, with its subcommand and the codex harness', async () => {
    const codex = await Registrations.codex();

    expect(codex.map(({ event }) => event).sort()).toEqual(codexEvents);
    for (const { event, command } of codex) {
      const subcommand = Object.entries(hookCommands).find(
        ([, name]) => name === event,
      )?.[0];
      expect(command).toBe(`dash-hooks ${subcommand} --harness codex`);
    }
  });

  it('asks only for Codex question tool calls on PreToolUse', async () => {
    const codex = await Registrations.codex();

    expect(codex.find(({ event }) => event === 'PreToolUse')?.matcher).toBe(
      'request_user_input|request_user_input_async',
    );
  });
});

describe('hook commands as Claude Code runs them', () => {
  let exec: ExecForm;

  beforeEach(async () => {
    exec = new ExecForm();
    await exec.prepare();
  });

  afterEach(async () => {
    await exec.remove();
  });

  it.each(registeredInvocations)(
    'hands dash-hooks its %s subcommand from %s',
    async (_subcommand, _name, invocation) => {
      await exec.run(invocation);

      expect(await exec.received()).toEqual([invocation.args.join(' ')]);
    },
  );
});

describe('registered hook invocations', () => {
  it.each(registrations)(
    'cover every Claude Code subcommand in %s',
    (_name, { invocations }) => {
      expect(invocations.map(({ args }) => args.join(' ')).sort()).toEqual(
        claudeCodeCommands.map(([command]) => command).sort(),
      );
    },
  );
});

describe('dash-heartbeats plugin version', () => {
  it('moves with the dash-hooks version the plugin pins', async () => {
    const [major, minor, patch] = await DashHeartbeatsPlugin.version();
    const [pinMajor, pinMinor, pinPatch] =
      await DashHeartbeatsPlugin.pinnedHooksVersion();

    expect([major, minor]).toEqual([pinMajor, pinMinor]);
    expect(patch).toBeGreaterThanOrEqual(pinPatch ?? 0);
  });
});
