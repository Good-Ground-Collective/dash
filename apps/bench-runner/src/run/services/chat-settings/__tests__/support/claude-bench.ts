import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { Options } from '@anthropic-ai/claude-agent-sdk/core';

import type { StartOverrides } from '#src/protocol/__tests__/support/start-lines.ts';
import { ClaudeChat } from '#src/run/services/chat-settings/__tests__/support/claude-chat.ts';
import { BenchNotInstalledError } from '#src/run/services/chat-settings/__tests__/support/claude-errors.ts';
import { StubMessagesApi } from '#src/run/services/chat-settings/__tests__/support/stub-messages-api.ts';
import { IsolatedClaude } from '#src/run/services/task-run/agent-run-options/__tests__/support/isolated-claude.ts';
import { SdkAgentRunOptions } from '#src/run/services/task-run/agent-run-options/sdk-agent-run-options.ts';
import { DenyingTaskPermissions } from '#src/run/services/task-run/__tests__/support/denying-task-permissions.ts';
import { RunContexts } from '#src/run/services/task-run/__tests__/support/run-contexts.ts';
import { BenchTaskPrompt } from '#src/run/services/task-prompt/bench-task-prompt.ts';

/** An isolated Claude Code that talks to a stub Messages API on this machine. */
export class ClaudeBench {
  private root = '';
  private installed: { claude: IsolatedClaude; api: StubMessagesApi } | null =
    null;

  get requests() {
    return this.installed?.api.requests ?? [];
  }

  /** The user content of each of the agent's requests, in the order of `requests`. */
  get userContents() {
    return this.installed?.api.userContents ?? [];
  }

  private get claudePath(): string {
    return IsolatedClaude.installedBinary() ?? '';
  }

  private get bench() {
    if (this.installed === null) {
      throw new BenchNotInstalledError();
    }
    return this.installed;
  }

  async install(): Promise<void> {
    this.root = await realpath(
      await mkdtemp(path.join(tmpdir(), 'bench-runner-claude-')),
    );
    const api = new StubMessagesApi({
      readFile: path.join(this.root, 'work', '.mcp.json'),
    });
    const apiUrl = await api.start();
    const claude = await IsolatedClaude.in({
      claudePath: this.claudePath,
      root: this.root,
      apiUrl,
    });
    this.installed = { claude, api };
  }

  /** Gives the project a custom slash command whose prompt is `prompt`. */
  async addCommand(name: string, prompt: string): Promise<void> {
    const folder = path.join(this.bench.claude.work, '.claude', 'commands');
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, `${name}.md`), prompt);
  }

  /** Stops the API and removes the folder, when there is one. */
  async remove(): Promise<void> {
    if (this.root === '') {
      return;
    }

    await this.installed?.api.stop();
    await rm(this.root, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 200,
    });
  }

  /** The options of a chat run, whose steps are each held until `afterStep` returns. */
  options(
    overrides: StartOverrides = {},
    afterStep: () => Promise<void> = () => Promise.resolve(),
  ): Options {
    const runOptions = new SdkAgentRunOptions({
      taskPrompt: new BenchTaskPrompt(),
      permissions: new DenyingTaskPermissions(),
      stepMessages: {
        afterStep: async () => {
          await afterStep();
          return {};
        },
      },
    });
    const { claude } = this.bench;
    const context = new RunContexts().of({
      kind: 'chat',
      claudePath: this.claudePath,
      cwd: claude.work,
      ...overrides,
    });
    return { ...runOptions.chat(context), env: claude.env };
  }

  /** Runs one turn and returns what the agent asked the model for in it, and the session's id. */
  async turnOf(chat: ClaudeChat) {
    const before = this.requests.length;
    const { session_id: sessionId } = await chat.turn('Read the file');
    return { sessionId, asked: this.requests.slice(before) };
  }

  /** One turn of a session of its own. */
  async oneTurn(options: Options) {
    const chat = new ClaudeChat({ options });
    try {
      return await this.turnOf(chat);
    } finally {
      chat.close();
    }
  }
}
