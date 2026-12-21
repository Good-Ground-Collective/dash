import { mkdir } from 'node:fs/promises';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { ZodError } from 'zod';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';
import { PermissionScenario } from '#src/__tests__/support/permission-scenario/permission-scenario.js';
import { MailboxTaskPermissionAsk } from '#src/services/task-permission-ask/task-permission-ask.js';
import { TaskPermissionRefusedError } from '#src/services/task-permission-ask/task-permission-errors.js';

let scenario: PermissionScenario;
let subject: MailboxTaskPermissionAsk;

beforeEach(async () => {
  scenario = new PermissionScenario();
  await scenario.setUp();
  subject = new MailboxTaskPermissionAsk({ pollIntervalMs: 20 });
});

afterEach(async () => {
  await scenario.remove();
});

class Requests {
  static for(
    overrides: Partial<Parameters<MailboxTaskPermissionAsk['ask']>[0]> = {},
  ): Parameters<MailboxTaskPermissionAsk['ask']>[0] {
    return {
      mailboxRoot: scenario.state.config.mailboxRoot,
      sessionId: AskScenario.SESSION,
      toolName: 'Bash',
      input: PermissionScenario.TOUCH,
      toolUseId: 'toolu_1',
      expiresAt: new Date(Date.now() + 5_000),
      cwd: scenario.workspace,
      ...overrides,
    };
  }
}

describe('MailboxTaskPermissionAsk answers', () => {
  it('allows when Dash answers Allow once, and reports the question as waiting first', async () => {
    const waiting: string[] = [];

    const result = await subject.ask(
      Requests.for({
        onWaiting: async (questionId) => {
          waiting.push(questionId);
          await scenario.decide(questionId, {
            decision: { behavior: 'allow' },
          });
        },
      }),
    );

    expect(result.decision).toBe('allow');
    expect(waiting).toEqual([result.questionId]);
  });

  it('denies with the owner note when Dash answers Deny', async () => {
    const result = await subject.ask(
      Requests.for({
        onWaiting: async (questionId) => {
          await scenario.decide(questionId, {
            decision: { behavior: 'deny', note: 'Not that file' },
          });
        },
      }),
    );

    expect(result).toMatchObject({
      decision: 'deny',
      message: 'Not that file',
    });
  });

  it('denies when Dash refused the question', async () => {
    const result = await subject.ask(
      Requests.for({
        onWaiting: async (questionId) => {
          await scenario.decide(questionId, { outcome: 'refused' });
        },
      }),
    );

    expect(result.decision).toBe('deny');
  });
});

describe('MailboxTaskPermissionAsk ending without an answer', () => {
  it('expires at expiresAt and withdraws the question', async () => {
    const result = await subject.ask(
      Requests.for({ expiresAt: new Date(Date.now() + 150) }),
    );
    const { answers } = await scenario.outbox();

    expect(result.decision).toBe('expired');
    expect(answers).toHaveLength(1);
    expect(answers[0]!.payload).toMatchObject({
      questionId: result.questionId,
      outcome: 'withdrawn',
    });
  });

  it('withdraws the question when the signal aborts', async () => {
    const controller = new AbortController();

    const result = await subject.ask(
      Requests.for({
        signal: controller.signal,
        onWaiting: async () => {
          controller.abort();
        },
      }),
    );
    const { answers } = await scenario.outbox();

    expect(result.decision).toBe('deny');
    expect(answers[0]!.payload).toMatchObject({
      questionId: result.questionId,
      outcome: 'withdrawn',
    });
  });

  it('refuses an expiresAt more than 16 minutes away and writes nothing', async () => {
    await expect(
      subject.ask(
        Requests.for({ expiresAt: new Date(Date.now() + 17 * 60_000) }),
      ),
    ).rejects.toBeInstanceOf(TaskPermissionRefusedError);

    expect((await scenario.outbox()).questions).toEqual([]);
  });
});

describe('MailboxTaskPermissionAsk refusing before it writes', () => {
  it('names the tool call in the refusal of a lifetime that is too long', async () => {
    await expect(
      subject.ask(
        Requests.for({
          toolUseId: 'toolu_long',
          expiresAt: new Date(Date.now() + 17 * 60_000),
        }),
      ),
    ).rejects.toThrow(/toolu_long/u);
  });

  it('names the tool call in the refusal of an input that is too long to show', async () => {
    await expect(
      subject.ask(
        Requests.for({
          toolUseId: 'toolu_big',
          input: { command: 'x'.repeat(100_000) },
        }),
      ),
    ).rejects.toThrow(/toolu_big/u);

    expect((await scenario.outbox()).questions).toEqual([]);
  });

  it('denies as stopped and writes nothing when the signal is already aborted', async () => {
    const waiting: string[] = [];

    const result = await subject.ask(
      Requests.for({
        signal: AbortSignal.abort(),
        onWaiting: (questionId) => {
          waiting.push(questionId);
        },
      }),
    );

    expect(result).toEqual({
      decision: 'deny',
      message: 'The task was stopped.',
    });
    expect(waiting).toEqual([]);
    expect((await scenario.outbox()).questions).toEqual([]);
  });

  it('expires and writes nothing when expiresAt has passed', async () => {
    const waiting: string[] = [];

    const result = await subject.ask(
      Requests.for({
        expiresAt: new Date(Date.now() - 1_000),
        onWaiting: (questionId) => {
          waiting.push(questionId);
        },
      }),
    );

    expect(result).toEqual({ decision: 'expired' });
    expect(waiting).toEqual([]);
    expect((await scenario.outbox()).questions).toEqual([]);
  });
});

describe('MailboxTaskPermissionAsk failures after publishing', () => {
  it('withdraws the question and rejects with the error when onWaiting throws', async () => {
    const failure = new Error('could not tell the host');

    await expect(
      subject.ask(
        Requests.for({
          onWaiting: () => Promise.reject(failure),
        }),
      ),
    ).rejects.toBe(failure);

    const { questions, answers } = await scenario.outbox();

    expect(answers).toHaveLength(1);
    expect(answers[0]!.payload).toMatchObject({
      questionId: questions[0]!.id,
      outcome: 'withdrawn',
      reason: 'agent',
    });
  });

  it('withdraws the question once and rejects when the wait itself throws', async () => {
    await expect(
      subject.ask(
        Requests.for({
          onWaiting: async (questionId) => {
            const mailbox = new SessionMailbox({
              root: scenario.state.config.mailboxRoot,
              sessionId: AskScenario.SESSION,
            });

            await mkdir(mailbox.answerFile(questionId), { recursive: true });
          },
        }),
      ),
    ).rejects.toThrow();

    const { questions, answers } = await scenario.outbox();

    expect(answers).toHaveLength(1);
    expect(answers[0]!.payload).toMatchObject({
      questionId: questions[0]!.id,
      outcome: 'withdrawn',
      reason: 'agent',
    });
  });

  it('rejects an invalid link and writes nothing', async () => {
    await expect(
      subject.ask(
        Requests.for({
          links: { repository: '' },
        }),
      ),
    ).rejects.toBeInstanceOf(ZodError);

    const { questions, answers } = await scenario.outbox();

    expect(questions).toEqual([]);
    expect(answers).toEqual([]);
  });
});

describe('MailboxTaskPermissionAsk question', () => {
  it('is the question the PermissionRequest hook writes for the same tool call', async () => {
    await scenario.setRole('orchestrator');
    const task = await subject.ask(
      Requests.for({
        onWaiting: async (questionId) => {
          await scenario.decide(questionId, {
            decision: { behavior: 'allow' },
          });
        },
      }),
    );
    await scenario.askPermission(async (questionId) => {
      await scenario.decide(questionId, { decision: { behavior: 'allow' } });
    });

    const { questions } = await scenario.outbox();
    const written = questions.find(({ id }) => id === task.questionId)!;
    const hook = questions.find(({ id }) => id !== task.questionId)!;
    const comparable = (question: typeof written) => {
      const { permission, ...payload } = question.payload;
      const { expiresAt: _expiresAt, ...rest } = permission!;

      return { ...payload, permission: rest };
    };

    expect(comparable(written)).toEqual(comparable(hook));
    expect(
      written.payload.questions[0]!.options.map(({ label }) => label),
    ).toEqual(['Allow once', 'Deny']);
  });

  it('carries the links the caller gives', async () => {
    const result = await subject.ask(
      Requests.for({
        links: { repository: 'acme/widgets', ticket: '#7' },
        expiresAt: new Date(Date.now() + 100),
      }),
    );
    const { questions } = await scenario.outbox();

    expect(
      questions.find(({ id }) => id === result.questionId)!.payload.links,
    ).toEqual({ repository: 'acme/widgets', ticket: '#7' });
  });
});
