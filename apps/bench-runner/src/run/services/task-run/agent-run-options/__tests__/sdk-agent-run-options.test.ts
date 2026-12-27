import { describe, expect, it } from 'vitest';

import type { StartAgent } from '#src/protocol/contracts/start-agent.schema.ts';
import { LineStepMessages } from '#src/run/services/step-messages/line-step-messages.ts';
import { BenchTaskPrompt } from '#src/run/services/task-prompt/bench-task-prompt.ts';
import { SdkAgentRunOptions } from '#src/run/services/task-run/agent-run-options/sdk-agent-run-options.ts';
import { DenyingTaskPermissions } from '#src/run/services/task-run/__tests__/support/denying-task-permissions.ts';
import { RunContexts } from '#src/run/services/task-run/__tests__/support/run-contexts.ts';

const contexts = new RunContexts();
const claudeCode = { type: 'preset', preset: 'claude_code' };
const prompt = new BenchTaskPrompt();
const stepMessages = new LineStepMessages({
  writer: { write: () => undefined },
  timeoutMs: 3_000,
});
const runOptions = new SdkAgentRunOptions({
  taskPrompt: prompt,
  permissions: new DenyingTaskPermissions(),
  stepMessages,
});
const agent: StartAgent = {
  id: 'agent-1',
  name: 'Reviewer',
  persona: 'You review changes.',
  enablePlugins: ['review@acme'],
  disablePlugins: ['noise@acme', 'dash-heartbeats@dash'],
};

describe('SdkAgentRunOptions without an agent', () => {
  it('appends only the instructions and overrides no settings', () => {
    const research = runOptions.research(contexts.of());
    const chat = runOptions.chat(contexts.of());

    expect(research.systemPrompt).toEqual({
      ...claudeCode,
      append: prompt.instructions(),
    });
    expect(chat.systemPrompt).toEqual({
      ...claudeCode,
      append: prompt.chatInstructions(),
    });
    expect(research).not.toHaveProperty('settings');
    expect(chat).not.toHaveProperty('settings');
  });
});

describe('SdkAgentRunOptions step hooks', () => {
  it('asks for messages after each tool of a chat, and never in research', () => {
    const afterStep = [{ hooks: [stepMessages.afterStep] }];

    expect(runOptions.chat(contexts.of()).hooks).toEqual({
      PostToolUse: afterStep,
      PostToolUseFailure: afterStep,
    });
    expect(runOptions.research(contexts.of())).not.toHaveProperty('hooks');
  });
});

describe('SdkAgentRunOptions with an agent', () => {
  it('puts the persona before the research and the chat instructions', () => {
    const run = contexts.of({ agent });

    expect(runOptions.research(run).systemPrompt).toEqual({
      ...claudeCode,
      append: `You review changes.\n\n${prompt.instructions()}`,
    });
    expect(runOptions.chat(run).systemPrompt).toEqual({
      ...claudeCode,
      append: `You review changes.\n\n${prompt.chatInstructions()}`,
    });
  });

  it('appends only the instructions for an empty persona', () => {
    const run = contexts.of({ agent: { ...agent, persona: '' } });

    expect(runOptions.research(run).systemPrompt).toEqual({
      ...claudeCode,
      append: prompt.instructions(),
    });
  });

  it('turns the plugins on and off, and leaves heartbeats alone', () => {
    const run = contexts.of({ agent });
    const expected = {
      enabledPlugins: { 'noise@acme': false, 'review@acme': true },
    };

    expect(runOptions.research(run).settings).toEqual(expected);
    expect(runOptions.chat(run).settings).toEqual(expected);
    expect(runOptions.research(run)).not.toHaveProperty('env');
  });
});

describe('SdkAgentRunOptions with a restriction', () => {
  const onlyMcpServers = {
    'plugin:dash-heartbeats:dash': {
      command: '/plugins/dash/mcp.sh',
      args: [],
      env: {},
      alwaysLoad: true,
    },
  };
  const restriction = {
    disablePlugins: ['noise@acme', 'dash-heartbeats@dash'],
    onlyMcpServers,
  };
  const restricted = {
    settings: {
      enabledPlugins: { 'noise@acme': false },
      disableClaudeAiConnectors: true,
    },
    strictMcpConfig: true,
    mcpServers: onlyMcpServers,
    settingSources: ['user', 'project', 'local'],
  };

  it('restricts research, a chat and a resumed chat', () => {
    const run = contexts.of({ protocol: 2, restriction });
    const resumed = contexts.of({
      protocol: 2,
      restriction,
      kind: 'chat',
      resumeSessionId: 'session-1',
    });

    for (const options of [
      runOptions.research(run),
      runOptions.chat(run),
      runOptions.chat(resumed),
    ]) {
      expect(options).toMatchObject(restricted);
      expect(options.hooks?.PreToolUse).toHaveLength(1);
    }
    expect(runOptions.chat(resumed).resume).toBe('session-1');
    expect(runOptions.chat(run).hooks).toHaveProperty('PostToolUse');
  });

  it('keeps the MCP servers of every other run', () => {
    for (const run of [contexts.of(), contexts.of({ agent })]) {
      for (const options of [runOptions.research(run), runOptions.chat(run)]) {
        expect(options).not.toHaveProperty('strictMcpConfig');
        expect(options).not.toHaveProperty('mcpServers');
        expect(options.hooks ?? {}).not.toHaveProperty('PreToolUse');
      }
    }
  });
});
