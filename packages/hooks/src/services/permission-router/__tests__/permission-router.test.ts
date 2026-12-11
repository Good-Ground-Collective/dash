import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';
import { PermissionScenario } from '#src/__tests__/support/permission-scenario/permission-scenario.js';
import { MailboxPermissionRouter } from '#src/services/permission-router/permission-router.js';
import { RelayHaltRecord } from '#src/services/relay-halt-record/relay-halt-record.js';

let scenario: PermissionScenario;

beforeEach(async () => {
  scenario = new PermissionScenario();
  await scenario.setUp();
});

afterEach(async () => {
  await scenario.remove();
});

describe('MailboxPermissionRouter routing', () => {
  it('does not route a worker session while the owner is not away', async () => {
    expect(
      await scenario.permissionRouter().routes(scenario.permissionInvocation()),
    ).toBe(false);
  });

  it('routes a worker session while the owner is away', async () => {
    await scenario.setAway(true);

    expect(
      await scenario.permissionRouter().routes(scenario.permissionInvocation()),
    ).toBe(true);
  });

  it('routes an orchestrator session whether or not the owner is away', async () => {
    await scenario.setRole('orchestrator');
    await scenario.setAway(false);

    expect(
      await scenario.permissionRouter().routes(scenario.permissionInvocation()),
    ).toBe(true);
  });

  it('never routes AskUserQuestion, which PreToolUse handles', async () => {
    await scenario.setRole('orchestrator');

    expect(
      await scenario.permissionRouter().routes(
        scenario.permissionInvocation({
          stdin: scenario.permissionStdin({ toolName: 'AskUserQuestion' }),
        }),
      ),
    ).toBe(false);
  });

  it('never routes other events, other harnesses or input it cannot read', async () => {
    await scenario.setRole('orchestrator');
    const router = scenario.permissionRouter();

    expect(
      await router.routes(scenario.permissionInvocation({ command: 'stop' })),
    ).toBe(false);
    expect(
      await router.routes(scenario.permissionInvocation({ harness: 'codex' })),
    ).toBe(false);
    expect(
      await router.routes(scenario.permissionInvocation({ stdin: 'not json' })),
    ).toBe(false);
    expect(
      await router.routes(
        scenario.permissionInvocation({
          stdin: JSON.stringify({ session_id: 'a', tool_name: 'Bash' }),
        }),
      ),
    ).toBe(false);
  });
});

describe('MailboxPermissionRouter routing a relay that cannot send', () => {
  it('does not route when the relay is not configured', async () => {
    await scenario.setRole('orchestrator');

    expect(
      await scenario
        .permissionRouter()
        .routes(scenario.permissionInvocation({ relayConfig: undefined })),
    ).toBe(false);
  });

  it('does not route once Mission Control has refused the key', async () => {
    await scenario.setRole('orchestrator');
    await RelayHaltRecord.record({
      haltPath: scenario.state.config.relayHaltPath,
      fingerprint: scenario.relayConfig.fingerprint,
      status: 401,
      now: AskScenario.NOW,
    });

    expect(
      await scenario.permissionRouter().routes(scenario.permissionInvocation()),
    ).toBe(false);
  });

  it.each([
    ['a Bash command', 'Bash', { command: `echo ${'a'.repeat(8000)}` }],
    ['the input of another tool', 'Write', { content: 'x'.repeat(9000) }],
  ])(
    'does not route %s too long for the wire, rather than cut it',
    async (_label, toolName, toolInput) => {
      const stdin = scenario.permissionStdin({ toolName, toolInput });

      await scenario.setRole('orchestrator');
      expect(
        await scenario
          .permissionRouter()
          .routes(scenario.permissionInvocation({ stdin })),
      ).toBe(false);
    },
  );
});

describe('MailboxPermissionRouter ask', () => {
  it('expires 15 minutes ahead by default, inside the 960-second hook timeout with its withdraw margin', async () => {
    await scenario.setRole('orchestrator');
    const interrupt = new AbortController();

    await scenario.askPermission(
      async () => {
        interrupt.abort();
      },
      {
        subject: new MailboxPermissionRouter({ config: scenario.state.config }),
        interrupt: interrupt.signal,
      },
    );

    const { permission } = (await scenario.outbox()).questions[0]!.payload;
    expect(
      Date.parse(permission?.expiresAt ?? '') - AskScenario.NOW.getTime(),
    ).toBe(15 * 60_000);
  });
});

describe('MailboxPermissionRouter decisions', () => {
  it('prints an allow and removes the answer file', async () => {
    await scenario.setRole('orchestrator');
    let file = '';

    const output = await scenario.askPermission(async (questionId) => {
      file = await scenario.decide(questionId, {
        decision: { behavior: 'allow' },
      });
    });

    expect(JSON.stringify(output)).toBe(
      '{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"}}}',
    );
    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
    expect((await scenario.outbox()).answers).toEqual([]);
  });

  it('prints a deny with the note as the message', async () => {
    await scenario.setRole('orchestrator');

    const output = await scenario.askPermission(async (questionId) => {
      await scenario.decide(questionId, {
        decision: { behavior: 'deny', note: 'Use the staging bucket' },
      });
    });

    expect(output).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PermissionRequest',
        decision: { behavior: 'deny', message: 'Use the staging bucket' },
      },
    });
  });

  it('prints a deny with a default message when there is no note, and never updatedPermissions', async () => {
    await scenario.setRole('orchestrator');

    const output = await scenario.askPermission(async (questionId) => {
      await scenario.decide(questionId, { decision: { behavior: 'deny' } });
    });

    expect(output?.hookSpecificOutput.decision).toEqual({
      behavior: 'deny',
      message: 'Denied from Dash.',
    });
    expect(JSON.stringify(output)).not.toContain('updatedPermissions');
  });

  it('reads decision over the selected option when both are present', async () => {
    await scenario.setRole('orchestrator');

    const output = await scenario.askPermission(async (questionId) => {
      await scenario.decide(questionId, {
        decision: { behavior: 'allow' },
        answers: [{ question: 'Allow Bash?', selected: ['Deny'] }],
      });
    });

    expect(output?.hookSpecificOutput.decision).toEqual({ behavior: 'allow' });
  });
});

describe('MailboxPermissionRouter with an older relay that strips decision', () => {
  it('allows when only "Allow once" is selected', async () => {
    await scenario.setRole('orchestrator');

    const output = await scenario.askPermission(async (questionId) => {
      await scenario.decide(questionId, {
        answers: [{ question: 'Allow Bash?', selected: ['Allow once'] }],
      });
    });

    expect(output?.hookSpecificOutput.decision).toEqual({ behavior: 'allow' });
  });

  it('allows nothing and withdraws when the answer names no option', async () => {
    await scenario.setRole('orchestrator');

    const output = await scenario.askPermission(async (questionId) => {
      await scenario.decide(questionId, {
        answers: [{ question: 'Allow Bash?', selected: [], other: 'ok' }],
      });
    });

    expect(output).toBeUndefined();
    expect((await scenario.outbox()).answers[0]?.payload).toMatchObject({
      outcome: 'withdrawn',
      reason: 'agent',
    });
  });
});

describe('MailboxPermissionRouter giving the prompt back', () => {
  it('withdraws and prints nothing when no answer comes before the wait ends', async () => {
    await scenario.setRole('orchestrator');

    const output = await scenario.askPermission(async () => undefined, {
      subject: scenario.permissionRouter({ waitMs: 150 }),
    });

    expect(output).toBeUndefined();
    const { questions, answers } = await scenario.outbox();
    expect(answers[0]?.payload).toEqual({
      questionId: questions[0]?.id,
      sessionId: AskScenario.SESSION,
      outcome: 'withdrawn',
      reason: 'agent',
      answeredIn: 'terminal',
      answers: [],
    });
  });

  it('waits no longer than the hook timeout allows, less the margin', async () => {
    await scenario.setRole('orchestrator');
    const started = Date.now();

    await scenario.askPermission(async () => undefined, {
      subject: scenario.permissionRouter({
        waitMs: 60_000,
        timeoutMs: 400,
        withdrawMarginMs: 200,
      }),
    });

    expect(Date.now() - started).toBeLessThan(2_000);
  });
});

describe('MailboxPermissionRouter when the owner returns or a signal comes', () => {
  it('withdraws with away-off and prints nothing when "I\'m away" switches off', async () => {
    await scenario.setAway(true);

    const output = await scenario.askPermission(async () => {
      await scenario.setAway(false);
    });

    expect(output).toBeUndefined();
    expect((await scenario.outbox()).answers[0]?.payload).toMatchObject({
      outcome: 'withdrawn',
      reason: 'away-off',
    });
  });

  it('keeps an orchestrator session waiting when the owner is not away', async () => {
    await scenario.setRole('orchestrator');
    await scenario.setAway(false);

    const output = await scenario.askPermission(async (questionId) => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      await scenario.decide(questionId, { decision: { behavior: 'allow' } });
    });

    expect(output?.hookSpecificOutput.decision.behavior).toBe('allow');
  });

  it('withdraws and prints nothing when a signal ends the hook', async () => {
    await scenario.setRole('orchestrator');
    const interrupt = new AbortController();

    const output = await scenario.askPermission(
      async () => {
        interrupt.abort();
      },
      { interrupt: interrupt.signal },
    );

    expect(output).toBeUndefined();
    expect((await scenario.outbox()).answers[0]?.payload).toMatchObject({
      outcome: 'withdrawn',
      reason: 'agent',
    });
  });
});

describe('MailboxPermissionRouter when the answer cannot be used', () => {
  it('prints nothing and sends no withdrawal when Dash refused the ask', async () => {
    await scenario.setRole('orchestrator');

    const output = await scenario.askPermission((id) =>
      scenario.answerWith(id, [], 'refused').then(() => undefined),
    );

    expect(output).toBeUndefined();
    expect(await scenario.relayedKinds()).toEqual(['agent.question']);
  });

  it('withdraws and fails when the answer file is not an agent.answer for the ask', async () => {
    await scenario.setRole('orchestrator');

    await expect(
      scenario.askPermission(async (questionId) => {
        const mailbox = await scenario.mailbox();
        await mkdir(mailbox.inboxDirectory, { recursive: true });
        await writeFile(mailbox.answerFile(questionId), '{"nope":true}');
      }),
    ).rejects.toThrow('not an agent.answer');

    expect((await scenario.outbox()).answers[0]?.payload.outcome).toBe(
      'withdrawn',
    );
  });

  it('leaves no file or folder on disk for a later tool call to match once it has finished', async () => {
    await scenario.setRole('orchestrator');

    await scenario.askPermission(async (questionId) => {
      await scenario.decide(questionId, { decision: { behavior: 'deny' } });
    });

    const folder = path.join(
      scenario.state.directory,
      'permission-asks',
      AskScenario.SESSION,
    );
    await expect(
      import('node:fs/promises').then(({ readdir }) => readdir(folder)),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
