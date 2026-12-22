import {
  AskRedirectReason,
  MailboxTaskPermissionAsk,
  type TaskPermissionAsk,
  type TaskPermissionAskRequest,
} from '@good-ground-collective/dash-hooks/task-runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StartLines } from '#src/protocol/__tests__/support/start-lines.ts';
import { DashMailbox } from '#src/run/__tests__/support/dash-mailbox.ts';
import { RecordingLineWriter } from '#src/run/__tests__/support/recording-line-writer.ts';
import { OwnerTaskPermissions } from '#src/run/services/task-permissions/owner-task-permissions.ts';

const starts = new StartLines();
let dash: DashMailbox;
let writer: RecordingLineWriter;

beforeEach(async () => {
  dash = await DashMailbox.create();
  writer = new RecordingLineWriter();
});

afterEach(async () => {
  vi.useRealTimers();
  await dash.remove();
});

class Prompts {
  static start(overrides: Parameters<StartLines['parsed']>[0] = {}) {
    return starts.parsed({
      deadline: new Date(Date.now() + 3_600_000).toISOString(),
      cwd: dash.root,
      ...overrides,
    });
  }

  static subject(ask: TaskPermissionAsk): OwnerTaskPermissions {
    return new OwnerTaskPermissions({
      ask,
      writer,
      mailboxRoot: dash.root,
      deadlineMarginMs: 30_000,
    });
  }

  static mailbox(): OwnerTaskPermissions {
    return Prompts.subject(
      new MailboxTaskPermissionAsk({ pollIntervalMs: 20 }),
    );
  }

  static decide(
    subject: OwnerTaskPermissions,
    overrides: {
      start?: ReturnType<typeof Prompts.start>;
      toolName?: string;
      input?: unknown;
      signal?: AbortSignal;
    } = {},
  ) {
    return subject.decide({
      start: overrides.start ?? Prompts.start(),
      sessionId: DashMailbox.SESSION,
      toolName: overrides.toolName ?? 'Bash',
      input: overrides.input ?? { command: 'ls' },
      toolUseId: 'toolu_1',
      signal: overrides.signal ?? new AbortController().signal,
    });
  }

  static async questionId(): Promise<string> {
    const [question] = await dash.untilEnvelopes('agent.question');
    return question?.id ?? '';
  }
}

class RecordingAsk implements TaskPermissionAsk {
  readonly requests: TaskPermissionAskRequest[] = [];

  ask(request: TaskPermissionAskRequest) {
    this.requests.push(request);
    return Promise.resolve({ decision: 'allow' as const });
  }
}

class ThrowingAsk implements TaskPermissionAsk {
  ask(): Promise<never> {
    return Promise.reject(new Error('The mailbox is full'));
  }
}

describe('OwnerTaskPermissions answers', () => {
  it('allows with the original input and reports waiting then settled', async () => {
    const subject = Prompts.mailbox();
    const pending = Prompts.decide(subject);
    const questionId = await Prompts.questionId();
    await dash.answer({ questionId, behavior: 'allow' });

    expect(await pending).toEqual({
      behavior: 'allow',
      updatedInput: { command: 'ls' },
    });
    expect(writer.lines).toEqual([
      expect.objectContaining({
        type: 'permission.waiting',
        questionId,
        toolName: 'Bash',
      }),
      { type: 'permission.settled', questionId, decision: 'allow' },
    ]);
  });

  it('denies with the owner note', async () => {
    const subject = Prompts.mailbox();
    const pending = Prompts.decide(subject);
    const questionId = await Prompts.questionId();
    await dash.answer({ questionId, behavior: 'deny', note: 'Not that file' });

    expect(await pending).toEqual({
      behavior: 'deny',
      message: 'Not that file',
    });
    expect(writer.lines.at(-1)).toEqual({
      type: 'permission.settled',
      questionId,
      decision: 'deny',
    });
  });

  it('denies saying nobody answered when the wait expires', async () => {
    const subject = Prompts.mailbox();

    const decision = await Prompts.decide(subject, {
      start: Prompts.start({ permissionTimeoutMs: 150 }),
    });

    expect(decision).toEqual({
      behavior: 'deny',
      message: 'Nobody answered the permission prompt in time.',
    });
    expect(writer.lines.at(-1)).toMatchObject({
      type: 'permission.settled',
      decision: 'expired',
    });
  });
});

describe('OwnerTaskPermissions asking', () => {
  it('asks with the working folder and an expiry of the permission timeout', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));
    const ask = new RecordingAsk();

    await Prompts.decide(Prompts.subject(ask), {
      start: Prompts.start({
        deadline: '2026-12-01T11:00:00.000Z',
        permissionTimeoutMs: 900_000,
        cwd: '/work/task-1',
      }),
    });

    expect(ask.requests[0]).toMatchObject({
      sessionId: DashMailbox.SESSION,
      toolName: 'Bash',
      cwd: '/work/task-1',
      expiresAt: new Date('2026-12-01T10:15:00.000Z'),
    });
  });

  it('never waits past the deadline minus 30 seconds', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));
    const ask = new RecordingAsk();

    await Prompts.decide(Prompts.subject(ask), {
      start: Prompts.start({ deadline: '2026-12-01T10:05:00.000Z' }),
    });

    expect(ask.requests[0]?.expiresAt).toEqual(
      new Date('2026-12-01T10:04:30.000Z'),
    );
  });

  it('does not cap a chat prompt at its deadline', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));
    const ask = new RecordingAsk();

    await Prompts.decide(Prompts.subject(ask), {
      start: Prompts.start({
        kind: 'chat',
        idleTimeoutMs: 60_000,
        deadline: '2026-12-01T09:00:00.000Z',
        permissionTimeoutMs: 900_000,
      }),
    });

    expect(ask.requests[0]?.expiresAt).toEqual(
      new Date('2026-12-01T10:15:00.000Z'),
    );
  });

  it('denies AskUserQuestion with the redirect text and asks nothing', async () => {
    const ask = new RecordingAsk();

    const decision = await Prompts.decide(Prompts.subject(ask), {
      toolName: 'AskUserQuestion',
    });

    expect(decision).toEqual({
      behavior: 'deny',
      message: AskRedirectReason.text(),
    });
    expect(ask.requests).toEqual([]);
    expect(writer.lines).toEqual([]);
  });
});

describe('OwnerTaskPermissions stopping', () => {
  it('withdraws an open prompt when the task stops and denies it', async () => {
    const subject = Prompts.mailbox();
    const controller = new AbortController();
    const pending = Prompts.decide(subject, { signal: controller.signal });
    const questionId = await Prompts.questionId();

    controller.abort();
    await subject.idle();

    expect(await pending).toEqual({
      behavior: 'deny',
      message: 'The task was stopped.',
    });
    expect(await dash.untilEnvelopes('agent.answer')).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({
          questionId,
          outcome: 'withdrawn',
        }),
      }),
    ]);
  });
});

describe('OwnerTaskPermissions failing', () => {
  it('denies with the error message and logs it', async () => {
    const decision = await Prompts.decide(Prompts.subject(new ThrowingAsk()));

    expect(decision).toEqual({
      behavior: 'deny',
      message: 'The mailbox is full',
    });
    expect(writer.diagnostics).toEqual([
      'Permission prompt for Bash failed: The mailbox is full',
    ]);
  });

  it('denies a call whose input is not JSON', async () => {
    const decision = await Prompts.decide(Prompts.subject(new RecordingAsk()), {
      input: { size: 10n },
    });

    expect(decision.behavior).toBe('deny');
    expect(writer.diagnostics).toHaveLength(1);
  });

  it('denies before a session exists', async () => {
    const decision = await Prompts.subject(new RecordingAsk()).decide({
      start: Prompts.start(),
      sessionId: undefined,
      toolName: 'Bash',
      input: {},
      toolUseId: 'toolu_1',
      signal: new AbortController().signal,
    });

    expect(decision.behavior).toBe('deny');
  });

  it.each([-1, 1.5])('rejects a deadline margin of %s', (deadlineMarginMs) => {
    expect(
      () =>
        new OwnerTaskPermissions({
          ask: new RecordingAsk(),
          writer,
          mailboxRoot: dash.root,
          deadlineMarginMs,
        }),
    ).toThrow();
  });
});
