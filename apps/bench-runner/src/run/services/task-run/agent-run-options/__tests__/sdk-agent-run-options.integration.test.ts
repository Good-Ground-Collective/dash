import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { StartOverrides } from '#src/protocol/__tests__/support/start-lines.ts';
import { LineStepMessages } from '#src/run/services/step-messages/line-step-messages.ts';
import { BenchTaskPrompt } from '#src/run/services/task-prompt/bench-task-prompt.ts';
import { IsolatedClaude } from '#src/run/services/task-run/agent-run-options/__tests__/support/isolated-claude.ts';
import { SdkAgentRunOptions } from '#src/run/services/task-run/agent-run-options/sdk-agent-run-options.ts';
import { DenyingTaskPermissions } from '#src/run/services/task-run/__tests__/support/denying-task-permissions.ts';
import { RunContexts } from '#src/run/services/task-run/__tests__/support/run-contexts.ts';

const claudePath = IsolatedClaude.installedBinary();
const skipped =
  claudePath === undefined
    ? ` (skipped: no Claude Code binary is installed for ${process.platform}-${process.arch})`
    : '';

const runOptions = new SdkAgentRunOptions({
  taskPrompt: new BenchTaskPrompt(),
  permissions: new DenyingTaskPermissions(),
  stepMessages: new LineStepMessages({
    writer: { write: () => undefined },
    timeoutMs: 3_000,
  }),
});

/** Claude Code refuses to bypass permissions as root. */
const asRoot = process.getuid?.() === 0;

describe.skipIf(claudePath === undefined)(
  `SdkAgentRunOptions on the real Claude Code${skipped}`,
  () => {
    let root = '';
    let claude: IsolatedClaude;

    beforeAll(async () => {
      root = await mkdtemp(path.join(tmpdir(), 'bench-runner-claude-'));
      claude = await IsolatedClaude.in({ claudePath: claudePath ?? '', root });
    }, 120_000);

    afterAll(async () => {
      await rm(root, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 200,
      });
    });

    const optionsFor = (overrides: StartOverrides) =>
      runOptions.research(
        new RunContexts().of({
          claudePath: claudePath ?? '',
          cwd: claude.work,
          ...overrides,
        }),
      );

    it('loads every plugin and MCP server for a run with no restriction', async () => {
      await claude.takeStarted();

      await expect(claude.connectedServers(optionsFor({}), 5)).resolves.toEqual(
        [
          'localsrv',
          'plugin:dash-heartbeats:dash',
          'plugin:other:dash',
          'projectsrv',
          'usersrv',
        ],
      );
      await expect(claude.takeStarted()).resolves.toEqual([
        'local',
        'plugin-dash-heartbeats',
        'plugin-other',
        'project',
        'user',
      ]);
    }, 60_000);

    it('loads and starts only the heartbeats server for a restricted run', async () => {
      const heartbeats = await claude.heartbeatsServer();
      await claude.takeStarted();
      const options = optionsFor({
        protocol: 2,
        restriction: {
          disablePlugins: ['other@dash'],
          onlyMcpServers: { 'plugin:dash-heartbeats:dash': heartbeats },
        },
      });

      await expect(claude.connectedServers(options, 1)).resolves.toEqual([
        'plugin:dash-heartbeats:dash',
      ]);
      await expect(claude.takeStarted()).resolves.toEqual([
        'plugin-dash-heartbeats',
      ]);
    }, 60_000);
  },
);

/** An isolated Claude Code installed for the cases of one block. */
class Sandbox {
  private root = '';
  private installed: IsolatedClaude | undefined;

  get claude(): IsolatedClaude {
    if (this.installed === undefined) {
      throw new Error('The sandbox is not installed');
    }
    return this.installed;
  }

  async install(): Promise<void> {
    this.root = await mkdtemp(path.join(tmpdir(), 'bench-runner-claude-'));
    this.installed = await IsolatedClaude.in({
      claudePath: claudePath ?? '',
      root: this.root,
    });
  }

  async remove(): Promise<void> {
    await rm(this.root, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 200,
    });
  }

  optionsFor(overrides: StartOverrides) {
    return runOptions.research(
      new RunContexts().of({
        claudePath: claudePath ?? '',
        cwd: this.claude.work,
        ...overrides,
      }),
    );
  }
}

describe.skipIf(claudePath === undefined)(
  `SdkAgentRunOptions on the real Claude Code, in a box${skipped}`,
  () => {
    const sandbox = new Sandbox();

    beforeAll(() => sandbox.install(), 120_000);
    afterAll(() => sandbox.remove());

    const boxedOptions = async (overrides: StartOverrides) =>
      sandbox.optionsFor({
        boxed: { pluginPaths: [await sandbox.claude.imagePlugin('extra')] },
        ...overrides,
      });
    const installed = [
      'localsrv',
      'plugin:dash-heartbeats:dash',
      'plugin:other:dash',
      'projectsrv',
      'usersrv',
    ];

    it.skipIf(asRoot)(
      'loads a plugin by path in a box, and a rule for its marketplace id turns it off',
      async () => {
        const loaded = await boxedOptions({});
        const ruled = await boxedOptions({
          agent: {
            id: 'agent-1',
            name: 'Reviewer',
            enablePlugins: [],
            disablePlugins: ['extra@dash'],
          },
        });

        await expect(
          sandbox.claude.connectedServers(loaded, 6),
        ).resolves.toEqual([...installed, 'plugin:extra:dash'].toSorted());
        await expect(
          sandbox.claude.connectedServers(ruled, 5),
        ).resolves.toEqual(installed);
      },
      90_000,
    );

    it.skipIf(asRoot)(
      'connects only the heartbeats server for a restricted run in a box',
      async () => {
        const heartbeats = await sandbox.claude.heartbeatsServer();
        const options = await boxedOptions({
          protocol: 2,
          restriction: {
            disablePlugins: ['other@dash'],
            onlyMcpServers: { 'plugin:dash-heartbeats:dash': heartbeats },
          },
        });
        await sandbox.claude.takeStarted();

        await expect(
          sandbox.claude.connectedServers(options, 1),
        ).resolves.toEqual(['plugin:dash-heartbeats:dash']);
        await expect(sandbox.claude.takeStarted()).resolves.toEqual([
          'plugin-dash-heartbeats',
        ]);
      },
      60_000,
    );
  },
);
