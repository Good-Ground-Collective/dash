import { describe, expect, it } from 'vitest';

import { resultLineSchema } from '#src/protocol/contracts/result-line.schema.ts';
import { AgentTaskRun } from '#src/run/services/task-run/agent-task-run.ts';
import { TaskHarness } from '#src/run/services/task-run/__tests__/support/task-harness.ts';

describe('AgentTaskRun construction', () => {
  it.each(['runnerVersion', 'sdkVersion'])('rejects an empty %s', (field) => {
    const { query } = TaskHarness.create([]);
    const props = {
      reader: { next: () => Promise.resolve(null), close: () => undefined },
      writer: { write: () => undefined, diagnostic: () => undefined },
      query: query.query,
      versionCheck: { assertSupported: () => Promise.resolve() },
      translator: {
        session: () => null,
        commandsChanged: () => null,
        terminalCommands: () => null,
        rateLimit: () => null,
        failure: () => null,
        summary: () => null,
      },
      taskPrompt: {
        prompt: () => '',
        instructions: () => '',
        chatInstructions: () => '',
        boxInstructions: () => '',
        continueMission: () => '',
        stopMission: () => '',
      },
      resultBuilder: {
        build: () =>
          resultLineSchema.parse({
            type: 'result',
            outcome: 'cancelled',
            durationMs: 0,
            errors: [],
          }),
      },
      permissions: {
        decide: () =>
          Promise.resolve({ behavior: 'deny' as const, message: 'no' }),
        idle: () => Promise.resolve(),
      },
      answerPublisher: { publish: () => Promise.reject(new Error('unused')) },
      runnerVersion: '0.0.0',
      sdkVersion: '1.0.0',
      [field]: '',
    };

    expect(() => new AgentTaskRun(props)).toThrow();
  });
});
