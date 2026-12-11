import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';
import { PermissionScenario } from '#src/__tests__/support/permission-scenario/permission-scenario.js';
import { PermissionTerminalCloser } from '#src/services/permission-router/permission-terminal-closer.js';

let scenario: PermissionScenario;
let closer: PermissionTerminalCloser;

beforeEach(async () => {
  scenario = new PermissionScenario();
  await scenario.setUp();
  await scenario.setRole('orchestrator');
  closer = new PermissionTerminalCloser({ config: scenario.state.config });
});

afterEach(async () => {
  await scenario.remove();
});

describe('PermissionTerminalCloser when the tool ran after a Yes in the terminal', () => {
  it.each(['post-tool-use', 'post-tool-use-failure'] as const)(
    'closes the ask as answered in the terminal on %s, and the hook then prints nothing and does not withdraw',
    async (event) => {
      let closed: boolean | undefined;

      const output = await scenario.askPermission(async () => {
        closed = await closer.close(scenario.toolRan({ event }));
      });

      expect(closed).toBe(true);
      expect(output).toBeUndefined();
      const { questions, answers } = await scenario.outbox();
      expect(answers).toHaveLength(1);
      expect(answers[0]?.payload).toEqual({
        questionId: questions[0]?.id,
        sessionId: AskScenario.SESSION,
        outcome: 'answered',
        answeredIn: 'terminal',
        answers: [],
      });
    },
  );

  it('leaves no file or folder for a later tool call to meet, once the hook has ended', async () => {
    await scenario.askPermission(async () => {
      await closer.close(scenario.toolRan());
    });

    const folder = path.join(
      scenario.state.directory,
      'permission-asks',
      AskScenario.SESSION,
    );
    await expect(readdir(folder)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('discards an answer from Dash that arrives as the tool ran', async () => {
    let file = '';

    const output = await scenario.askPermission(async (questionId) => {
      await closer.close(scenario.toolRan());
      file = await scenario.decide(questionId, {
        decision: { behavior: 'allow' },
      });
    });

    expect(output).toBeUndefined();
    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('PermissionTerminalCloser closes nothing it should not', () => {
  it.each([
    ['another tool', { toolName: 'Edit' }],
    ['another command', { toolInput: { command: 'touch ~/other' } }],
    [
      'the same command with an extra field',
      { toolInput: { command: 'touch ~/probe', description: 'Probe', x: 1 } },
    ],
    ['another session', { extra: { session_id: 'someone-else' } }],
    ['another agent', { extra: { agent_id: 'subagent-9' } }],
  ])('does not close an ask for %s', async (_name, overrides) => {
    let closed: boolean | undefined;

    const output = await scenario.askPermission(
      async () => {
        closed = await closer.close(scenario.toolRan(overrides));
      },
      { subject: scenario.permissionRouter({ waitMs: 200 }) },
    );

    expect(closed).toBe(false);
    expect(output).toBeUndefined();
    expect((await scenario.outbox()).answers[0]?.payload).toMatchObject({
      outcome: 'withdrawn',
      reason: 'agent',
    });
  });
});

describe('PermissionTerminalCloser matching a tool call', () => {
  it('matches the same input whatever order its keys come in', async () => {
    let closed: boolean | undefined;

    await scenario.askPermission(async () => {
      closed = await closer.close(
        scenario.toolRan({
          toolInput: { description: 'Probe', command: 'touch ~/probe' },
        }),
      );
    });

    expect(closed).toBe(true);
  });

  it('matches when the tool ran in another working directory, as after a Bash cd', async () => {
    let closed: boolean | undefined;

    const output = await scenario.askPermission(async () => {
      closed = await closer.close(scenario.toolRan({ cwd: '/elsewhere' }));
    });

    expect(closed).toBe(true);
    expect(output).toBeUndefined();
    expect((await scenario.outbox()).answers[0]?.payload).toMatchObject({
      outcome: 'answered',
      answeredIn: 'terminal',
    });
  });

  it('closes nothing for a tool call that needed no prompt, and writes nothing', async () => {
    expect(await closer.close(scenario.toolRan())).toBe(false);

    expect((await scenario.outbox()).answers).toEqual([]);
    await expect(
      stat(path.join(scenario.state.directory, 'permission-asks')),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('ignores other events, Codex and input it cannot read', async () => {
    const base = scenario.toolRan();

    expect(await closer.close({ ...base, command: 'stop' })).toBe(false);
    expect(await closer.close({ ...base, harness: 'codex' })).toBe(false);
    expect(await closer.close({ ...base, stdin: 'not json' })).toBe(false);
    expect(await closer.close({ ...base, command: undefined })).toBe(false);
  });
});

describe('PermissionTerminalCloser with identical asks', () => {
  it.each([
    ['in the same directory', ['/work', '/work']],
    ['in different directories', ['/work', '/other']],
  ])(
    'closes neither of two identical asks %s, which cannot be told apart',
    async (_name, directories) => {
      const gate = Promise.withResolvers<void>();
      const asks = directories.map((cwd) =>
        scenario.permissionRouter({ waitMs: 400 }).ask({
          stdin: scenario.permissionStdin({ cwd }),
          now: AskScenario.NOW,
          onQuestionWritten: async () => gate.promise,
        }),
      );
      await scenario.waitForQuestions(2);

      const closed = await closer.close(scenario.toolRan());
      gate.resolve();
      await Promise.all(asks);

      expect(closed).toBe(false);
      const { answers } = await scenario.outbox();
      expect(answers.map(({ payload }) => payload.outcome)).toEqual([
        'withdrawn',
        'withdrawn',
      ]);
    },
  );

  it('does not let the tool call of an ask Dash allowed close an identical ask still waiting', async () => {
    const stdin = scenario.permissionStdin();
    const stop = [new AbortController(), new AbortController()];
    const gate = Promise.withResolvers<void>();
    const asks = stop.map((controller) =>
      scenario.permissionRouter().ask({
        stdin,
        now: AskScenario.NOW,
        interrupt: controller.signal,
        onQuestionWritten: async () => gate.promise,
      }),
    );
    const [first] = await scenario.waitForQuestions(2);
    await scenario.decide(first?.id ?? '', { decision: { behavior: 'allow' } });
    gate.resolve();
    const outputs = await Promise.race(
      asks.map(async (ask) => ask.then((output) => output)),
    );
    expect(outputs?.hookSpecificOutput.decision.behavior).toBe('allow');

    const closed = await closer.close(scenario.toolRan());
    for (const controller of stop) {
      controller.abort();
    }
    await Promise.all(asks);

    expect(closed).toBe(false);
    const { answers } = await scenario.outbox();
    expect(answers.map(({ payload }) => payload.outcome)).toEqual([
      'withdrawn',
    ]);
  });
});
