import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';
import { ClaudeBench } from '#src/run/services/chat-settings/__tests__/support/claude-bench.ts';
import { ClaudeChat } from '#src/run/services/chat-settings/__tests__/support/claude-chat.ts';
import { AgentSdkMessageTranslator } from '#src/run/services/sdk-message-translator/agent-sdk-message-translator.ts';
import { LimitedSessionOptionsLineBuilder } from '#src/run/services/session-options/limited-session-options-line-builder.ts';
import { IsolatedClaude } from '#src/run/services/task-run/agent-run-options/__tests__/support/isolated-claude.ts';

const claudePath = IsolatedClaude.installedBinary();
const skipped =
  claudePath === undefined
    ? ` (skipped: no Claude Code binary is installed for ${process.platform}-${process.arch})`
    : '';

const bench = new ClaudeBench();

beforeAll(async () => {
  if (claudePath !== undefined) {
    await bench.install();
    await bench.addCommand('greet', 'Say hello to $ARGUMENTS.');
  }
}, 120_000);
afterAll(() => bench.remove());

describe.skipIf(claudePath === undefined)(
  `The session.options line of a real Claude Code session${skipped}`,
  () => {
    it('lists the custom command and leaves out the terminal-only ones', async () => {
      const translator = new AgentSdkMessageTranslator();
      const builder = new LimitedSessionOptionsLineBuilder({
        modelLimit: runnerConfig.sessionOptionsModelLimit,
        commandLimit: runnerConfig.sessionOptionsCommandLimit,
        aliasLimit: runnerConfig.sessionOptionsAliasLimit,
        nameLimitBytes: runnerConfig.sessionOptionsNameLimitBytes,
        descriptionLimitBytes: runnerConfig.sessionOptionsDescriptionLimitBytes,
        argumentHintLimitBytes:
          runnerConfig.sessionOptionsArgumentHintLimitBytes,
        lineLimitBytes: runnerConfig.stdoutLineLimitBytes,
      });
      const chat = new ClaudeChat({ options: bench.options() });

      try {
        const { models, commands } = await chat.session.initializationResult();
        await chat.turn('/usage');
        const terminalCommands = chat.messages.flatMap(
          (message) => translator.terminalCommands(message) ?? [],
        );

        const line = builder.build({ models, commands, terminalCommands });

        const names = line.commands.map(({ name }) => name);
        const listedByClaude = commands.map(({ name }) => name);
        expect(names).toContain('greet');
        expect(terminalCommands).not.toEqual([]);
        expect(
          listedByClaude.filter((name) => terminalCommands.includes(name)),
        ).not.toEqual([]);
        expect(names.filter((name) => terminalCommands.includes(name))).toEqual(
          [],
        );
        expect(line.models).not.toEqual([]);
      } finally {
        chat.close();
      }
    }, 60_000);
  },
);
