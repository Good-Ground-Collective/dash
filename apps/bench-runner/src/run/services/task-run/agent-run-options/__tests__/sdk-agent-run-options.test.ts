import { describe, expect, it } from 'vitest';

import type { StartAgent } from '#src/protocol/contracts/start-agent.schema.ts';
import { BenchTaskPrompt } from '#src/run/services/task-prompt/bench-task-prompt.ts';
import { SdkAgentRunOptions } from '#src/run/services/task-run/agent-run-options/sdk-agent-run-options.ts';
import { DenyingTaskPermissions } from '#src/run/services/task-run/__tests__/support/denying-task-permissions.ts';
import { RunContexts } from '#src/run/services/task-run/__tests__/support/run-contexts.ts';

const contexts = new RunContexts();
const claudeCode = { type: 'preset', preset: 'claude_code' };
const prompt = new BenchTaskPrompt();
const runOptions = new SdkAgentRunOptions({
  taskPrompt: prompt,
  permissions: new DenyingTaskPermissions(),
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
