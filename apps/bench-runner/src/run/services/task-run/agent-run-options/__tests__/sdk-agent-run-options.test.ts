import { describe, expect, it } from 'vitest';

import type { StartOverrides } from '#src/protocol/__tests__/support/start-lines.ts';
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

describe('SdkAgentRunOptions effort', () => {
  it('passes the effort of the start line to a research run and a chat run', () => {
    const context = contexts.of({ effort: 'high' });

    expect(runOptions.research(context).effort).toBe('high');
    expect(runOptions.chat(context).effort).toBe('high');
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

const boxed = {
  pluginPaths: ['/opt/dash/plugins/dash', '/opt/dash/plugins/flight-rules'],
};
/** The options of research, a chat and a resumed chat of one start line. */
class Variants {
  static of(overrides: StartOverrides = {}) {
    const chat = { ...overrides, kind: 'chat' };
    return [
      runOptions.research(contexts.of(overrides)),
      runOptions.chat(contexts.of(chat)),
      runOptions.chat(contexts.of({ ...chat, resumeSessionId: 'session-1' })),
    ];
  }
}

describe('SdkAgentRunOptions in a box', () => {
  it('bypasses permissions and loads the plugins of the image in order', () => {
    for (const options of Variants.of({ boxed })) {
      expect(options).toMatchObject({
        permissionMode: 'bypassPermissions',
        allowDangerouslySkipPermissions: true,
        settingSources: ['user', 'project', 'local'],
        plugins: boxed.pluginPaths.map((path) => ({ type: 'local', path })),
        settings: { enabledPlugins: { 'dash-heartbeats@inline': true } },
      });
      expect(options.canUseTool).toBeTypeOf('function');
    }
  });

  it('keeps the prompts and the installed plugins on the bench machine', () => {
    for (const options of Variants.of()) {
      expect(options.permissionMode).toBe('default');
      expect(options).not.toHaveProperty('allowDangerouslySkipPermissions');
      expect(options).not.toHaveProperty('plugins');
      expect(options).not.toHaveProperty('settings');
    }
  });

  it('tells research and a chat about the box after their instructions', () => {
    const run = contexts.of({ agent, boxed });
    const append = (instructions: string) =>
      `You review changes.\n\n${instructions}\n\n${prompt.boxInstructions()}`;

    expect(runOptions.research(run).systemPrompt).toEqual({
      ...claudeCode,
      append: append(prompt.instructions()),
    });
    expect(runOptions.chat(run).systemPrompt).toEqual({
      ...claudeCode,
      append: append(prompt.chatInstructions()),
    });
  });
});

describe('SdkAgentRunOptions plugin rules in a box', () => {
  it('applies the rules of an agent to the plugins of the image too', () => {
    for (const options of Variants.of({ agent, boxed })) {
      expect(options.settings).toEqual({
        enabledPlugins: {
          'noise@acme': false,
          'noise@inline': false,
          'review@acme': true,
          'review@inline': true,
          'dash-heartbeats@inline': true,
        },
      });
    }
  });

  it('keeps heartbeats on whatever a rule names', () => {
    const run = contexts.of({
      boxed,
      agent: {
        ...agent,
        enablePlugins: [],
        disablePlugins: ['dash-heartbeats@other'],
      },
    });

    expect(runOptions.research(run).settings).toMatchObject({
      enabledPlugins: { 'dash-heartbeats@inline': true },
    });
  });

  it('loosens nothing that restricts a run', () => {
    const onlyMcpServers = {
      'plugin:dash-heartbeats:dash': {
        command: '/plugins/dash/mcp.sh',
        args: [],
        env: {},
        alwaysLoad: true,
      },
    };
    const restriction = { disablePlugins: ['noise@acme'], onlyMcpServers };

    for (const options of Variants.of({ protocol: 2, restriction, boxed })) {
      expect(options).toMatchObject({
        permissionMode: 'bypassPermissions',
        strictMcpConfig: true,
        mcpServers: onlyMcpServers,
      });
      expect(options.settings).toEqual({
        enabledPlugins: {
          'noise@acme': false,
          'dash-heartbeats@inline': true,
        },
        disableClaudeAiConnectors: true,
      });
      expect(options.hooks?.PreToolUse).toHaveLength(1);
    }
  });
});
