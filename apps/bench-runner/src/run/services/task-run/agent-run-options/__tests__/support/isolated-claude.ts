import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { promisify } from 'node:util';

import { query } from '@anthropic-ai/claude-agent-sdk/core';
import type { Options } from '@anthropic-ai/claude-agent-sdk/core';
import { expect, vi } from 'vitest';
import { z } from 'zod';

const run = promisify(execFile);

/** A stdio MCP server that notes its name in a log when it starts. */
const stubServer = `import { appendFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const [name, log] = process.argv.slice(2);
appendFileSync(log, name + '\\n');
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined) return;
  const results = {
    initialize: { protocolVersion: params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name, version: '1' } },
    'tools/list': { tools: [{ name: 'ask_human', description: name, inputSchema: { type: 'object' } }] },
  };
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result: results[method] ?? {} }) + '\\n');
});
`;

const listedPluginsSchema = z.array(
  z.object({
    id: z.string(),
    installPath: z.string().optional(),
    readFromFolder: z.string().optional(),
  }),
);

interface StubCommand {
  command: string;
  args: string[];
}

const isolatedClaudePropsSchema = z.object({
  claudePath: z.string().describe('The Claude Code binary to run.'),
  root: z.string().describe('An empty folder that holds everything it reads.'),
  apiUrl: z
    .url()
    .default('http://127.0.0.1:9')
    .describe('The Messages API it calls; by default one that never answers.'),
});

/**
 * A Claude Code with a home and configuration of its own, holding the two plugins of a `dash`
 * marketplace and a user, a local and a project MCP server, each a stub.
 */
export class IsolatedClaude {
  private readonly props: z.output<typeof isolatedClaudePropsSchema>;

  constructor(props: z.input<typeof isolatedClaudePropsSchema>) {
    this.props = isolatedClaudePropsSchema.parse(props);
  }

  get work(): string {
    return path.join(this.props.root, 'work');
  }

  /** The whole environment of the binary, which inherits nothing. */
  get env() {
    const { root, apiUrl } = this.props;
    const bin = [path.dirname(process.execPath), '/usr/bin', '/bin'];
    return {
      PATH: bin.join(path.delimiter),
      HOME: path.join(root, 'home'),
      CLAUDE_CONFIG_DIR: path.join(root, 'config'),
      ANTHROPIC_API_KEY: 'fake-api-key',
      ANTHROPIC_BASE_URL: apiUrl,
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      DISABLE_AUTOUPDATER: '1',
    };
  }

  private get log(): string {
    return path.join(this.props.root, 'started.log');
  }

  private get stubPath(): string {
    return path.join(this.props.root, 'stub.mjs');
  }

  async install(): Promise<void> {
    const market = path.join(this.props.root, 'market');
    for (const folder of ['home', 'config', 'work']) {
      await mkdir(path.join(this.props.root, folder));
    }
    await writeFile(this.stubPath, stubServer);
    await this.writeMarketplace(market);
    await this.write(
      path.join(this.work, '.mcp.json'),
      JSON.stringify({ mcpServers: { projectsrv: this.stub('project') } }),
    );

    await this.cli('plugin', 'marketplace', 'add', market);
    await this.cli('plugin', 'install', 'dash-heartbeats@dash');
    await this.cli('plugin', 'install', 'other@dash');
    for (const scope of ['user', 'local']) {
      const { command, args } = this.stub(scope);
      const server = [`${scope}srv`, '--', command, ...args];
      await this.cli('mcp', 'add', '-s', scope, ...server);
    }
    await this.approveProjectServers();
  }

  /** A plugin folder that no marketplace installed, as a container image holds them. */
  async imagePlugin(name: string): Promise<string> {
    const folder = path.join(this.props.root, 'image', name);
    await this.writePlugin(folder, name, `image-${name}`);
    return folder;
  }

  /** The heartbeats plugin's server as the daemon hands it to a restricted run. */
  async heartbeatsServer() {
    const listed = listedPluginsSchema.parse(
      JSON.parse(await this.cli('plugin', 'list', '--json')),
    );
    const plugin = listed.find(({ id }) => id === 'dash-heartbeats@dash');
    const root = plugin?.readFromFolder ?? plugin?.installPath ?? '';
    return {
      ...this.stub('plugin-dash-heartbeats'),
      env: { CLAUDE_PLUGIN_ROOT: root },
      alwaysLoad: true,
    };
  }

  /**
   * The MCP servers a session with the options has connected, once at least `atLeast` are and none
   * is still starting. The session is never sent a prompt.
   */
  async connectedServers(options: Options, atLeast: number): Promise<string[]> {
    const done = Promise.withResolvers<undefined>();
    const session = query({
      prompt: (async function* () {
        await done.promise;
        yield* [];
      })(),
      options: { ...options, env: this.env },
    });
    try {
      await session.initializationResult();
      return await vi.waitFor(
        async () => {
          const servers = await session.mcpServerStatus();
          const names = servers
            .filter(({ status }) => status === 'connected')
            .map(({ name }) => name);
          expect(names.length).toBeGreaterThanOrEqual(atLeast);
          expect(servers.map(({ status }) => status)).not.toContain('pending');
          return names.toSorted();
        },
        { timeout: 30_000, interval: 250 },
      );
    } finally {
      done.resolve(undefined);
      session.close();
    }
  }

  /** The names of the stubs that have started since the last call. */
  async takeStarted(): Promise<string[]> {
    const names = await readFile(this.log, 'utf8').catch(() => '');
    await writeFile(this.log, '');
    return names.split('\n').filter(Boolean).toSorted();
  }

  private stub(name: string) {
    const args = [this.stubPath, name, this.log];
    return { command: process.execPath, args } satisfies StubCommand;
  }

  /** A `dash` marketplace in a folder, each of its plugins with one stub server. */
  private async writeMarketplace(market: string): Promise<void> {
    const names = ['dash-heartbeats', 'other'];
    await this.write(
      path.join(market, '.claude-plugin', 'marketplace.json'),
      JSON.stringify({
        name: 'dash',
        owner: { name: 'test' },
        plugins: names.map((name) => ({
          name,
          source: `./${name}`,
          description: name,
        })),
      }),
    );
    for (const name of names) {
      await this.writePlugin(path.join(market, name), name, `plugin-${name}`);
    }
  }

  private async writePlugin(
    folder: string,
    name: string,
    server: string,
  ): Promise<void> {
    await this.write(
      path.join(folder, '.claude-plugin', 'plugin.json'),
      JSON.stringify({ name, version: '1.0.0', description: name }),
    );
    await this.write(
      path.join(folder, '.mcp.json'),
      JSON.stringify({ mcpServers: { dash: this.stub(server) } }),
    );
  }

  /** Claude Code starts a project's `.mcp.json` servers only once its owner has approved them. */
  private async approveProjectServers(): Promise<void> {
    const file = path.join(this.props.root, 'config', 'settings.json');
    const settings = z
      .record(z.string(), z.json())
      .parse(JSON.parse(await readFile(file, 'utf8')));
    await this.write(
      file,
      JSON.stringify({ ...settings, enableAllProjectMcpServers: true }),
    );
  }

  private async write(file: string, text: string): Promise<void> {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text);
  }

  private async cli(...args: string[]): Promise<string> {
    const { stdout } = await run(this.props.claudePath, args, {
      cwd: this.work,
      env: this.env,
      timeout: 60_000,
    });
    return stdout;
  }

  /** The Claude Code binary the SDK would run, from its optional package for this platform. */
  static installedBinary(): string | undefined {
    const fromSdk = createRequire(
      createRequire(import.meta.url).resolve('@anthropic-ai/claude-agent-sdk'),
    );
    const musl =
      process.platform === 'linux' &&
      !('glibcVersionRuntime' in Object(process.report.getReport()).header);
    const platform = `${process.platform}-${process.arch}${musl ? '-musl' : ''}`;
    const file = process.platform === 'win32' ? 'claude.exe' : 'claude';
    try {
      const binary = fromSdk.resolve(
        `@anthropic-ai/claude-agent-sdk-${platform}/${file}`,
      );
      return existsSync(binary) ? binary : undefined;
    } catch {
      return undefined;
    }
  }

  static async in(props: z.input<typeof isolatedClaudePropsSchema>) {
    const claude = new IsolatedClaude({
      ...props,
      root: await realpath(props.root),
    });
    await claude.install();
    return claude;
  }
}
