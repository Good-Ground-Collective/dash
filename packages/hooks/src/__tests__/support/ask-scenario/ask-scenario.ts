import type { ChildProcess } from 'node:child_process';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  type AgentAnswer,
  agentAnswer,
  type AgentQuestion,
  agentQuestion,
} from '@good-ground-collective/agentic-communication-standards';
import type { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { expect } from 'vitest';
import { z } from 'zod';

import {
  type HookRun,
  HookProcess,
} from '#src/__tests__/support/hook-process/hook-process.js';
import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { MailboxOutbox } from '#src/services/mailbox-outbox/mailbox-outbox.js';
import { RecordedPayloads } from '#src/__tests__/support/recorded-payloads.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import {
  type DashAskInvocation,
  MailboxDashAskRouter,
} from '#src/services/dash-ask-router/dash-ask-router.js';

export interface EnvelopeEntry {
  question: string;
  selected: string[];
  other?: string;
}

/** A scratch state with a checkout, and helpers to play Dash's side of a hook-routed `AskUserQuestion`. */
export class AskScenario {
  readonly state = new ScratchState();
  readonly workspace = path.join(this.state.directory, 'work');

  async setUp(): Promise<void> {
    await mkdir(path.join(this.workspace, '.git'), { recursive: true });
    await writeFile(
      path.join(this.workspace, '.git', 'HEAD'),
      'ref: refs/heads/feat/example\n',
    );
    await writeFile(
      path.join(this.workspace, '.git', 'config'),
      '[remote "origin"]\n\turl = git@github.com:acme/widgets.git\n',
    );
  }

  async remove(): Promise<void> {
    await this.state.remove();
  }

  router(timing: { timeoutMs?: number; withdrawMarginMs?: number } = {}) {
    return new MailboxDashAskRouter({
      config: this.state.config,
      pollIntervalMs: 20,
      timeoutMs: timing.timeoutMs ?? AskScenario.ROUTER_TIMEOUT_MS,
      withdrawMarginMs: timing.withdrawMarginMs ?? 0,
    });
  }

  /** The `pre-tool-use` hook stdin for the raw questions, from the scratch checkout unless `cwd` is given. */
  stdin(overrides: { toolName?: string; cwd?: string } = {}): string {
    return JSON.stringify({
      ...RecordedPayloads.for('pre-tool-use', {
        cwd: overrides.cwd ?? this.workspace,
        transcriptPath: 'unused',
      }),
      tool_name: overrides.toolName ?? 'AskUserQuestion',
      tool_input: { questions: AskScenario.RAW_QUESTIONS },
    });
  }

  invocation(overrides: Partial<DashAskInvocation> = {}): DashAskInvocation {
    return {
      command: 'pre-tool-use',
      harness: 'claude-code',
      stdin: this.stdin(),
      ...overrides,
    };
  }

  async setAway(away: boolean): Promise<void> {
    await writeFile(
      this.state.config.awayCachePath,
      JSON.stringify({
        away,
        updatedAt: null,
        fetchedAt: AskScenario.NOW.toISOString(),
      }),
    );
  }

  async setRole(role: 'orchestrator' | 'worker'): Promise<void> {
    const mailbox = await this.mailbox();
    await writeFile(mailbox.sessionDescriptorFile, JSON.stringify({ role }));
  }

  async mailbox(): Promise<SessionMailbox> {
    return this.state.createSession(AskScenario.SESSION);
  }

  /** The envelope kinds in the order the relay would deliver them, via `MailboxOutbox.waiting`. */
  async relayedKinds(): Promise<string[]> {
    const files = await MailboxOutbox.waiting(this.state.config.mailboxRoot);
    return Promise.all(
      files.map(async (file) => {
        expect(path.basename(file)).toMatch(/^[0-9a-f-]{36}\.json$/);
        return z
          .object({ kind: z.string() })
          .parse(JSON.parse(await readFile(file, 'utf8'))).kind;
      }),
    );
  }

  /** The questions and withdrawals in the outbox, each parsed with its standards schema. */
  async outbox(): Promise<{
    questions: AgentQuestion[];
    answers: AgentAnswer[];
  }> {
    const { outboxDirectory } = await this.mailbox();
    const names = (await readdir(outboxDirectory).catch(() => [])).filter(
      (name) => !name.startsWith('.'),
    );
    const envelopes: unknown[] = await Promise.all(
      names.map(async (name) =>
        JSON.parse(await readFile(path.join(outboxDirectory, name), 'utf8')),
      ),
    );

    return {
      questions: envelopes.flatMap((envelope) => {
        const parsed = agentQuestion.schema.safeParse(envelope);
        return parsed.success ? [parsed.data] : [];
      }),
      answers: envelopes.flatMap((envelope) => {
        const parsed = agentAnswer.schema.safeParse(envelope);
        return parsed.success ? [parsed.data] : [];
      }),
    };
  }

  /** Asks, and when the question lands in the outbox runs `respond` with its ID, as Dash would after the relay forwards it. */
  ask(
    respond: (questionId: string) => Promise<string | void>,
    options: {
      subject?: MailboxDashAskRouter;
      stdin?: string;
      interrupt?: AbortSignal;
    } = {},
  ) {
    return (options.subject ?? this.router()).ask({
      interrupt: options.interrupt,
      ...this.invocation(
        options.stdin === undefined ? {} : { stdin: options.stdin },
      ),
      now: AskScenario.NOW,
      onQuestionWritten: async () => {
        const { questions } = await this.outbox();
        await respond(questions[0]?.id ?? '');
      },
    });
  }

  /** Writes the answer the way Dash does, a temp dot-file and then a rename, so the hook never reads half of it. */
  async answerWith(
    questionId: string,
    answers: EnvelopeEntry[],
    outcome: 'answered' | 'cancelled' | 'refused' = 'answered',
  ): Promise<string> {
    const mailbox = await this.mailbox();
    const file = mailbox.answerFile(questionId);

    await mkdir(mailbox.inboxDirectory, { recursive: true });
    const temporary = path.join(
      mailbox.inboxDirectory,
      `.${path.basename(file)}.tmp`,
    );
    await writeFile(
      temporary,
      JSON.stringify({
        schemaVersion: '1.0',
        kind: 'agent.answer',
        id: '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c56',
        emittedAt: AskScenario.NOW.toISOString(),
        payload: {
          questionId,
          sessionId: AskScenario.SESSION,
          outcome,
          answeredIn: 'dash',
          answers: outcome === 'answered' ? answers : [],
          issues:
            outcome === 'refused'
              ? [{ path: '', message: 'malformed' }]
              : undefined,
        },
      }),
    );
    await rename(temporary, file);

    return file;
  }

  /** Runs the real `dash-hooks pre-tool-use` process for the raw questions. */
  runProcess(onStart?: (child: ChildProcess) => void): Promise<HookRun> {
    return HookProcess.run({
      onStart,
      stateDirectory: this.state.directory,
      command: 'pre-tool-use',
      stdin: this.stdin({ cwd: this.state.directory }),
      env: { AGENTIC_STATE_DIR: this.state.config.mailboxRoot },
    });
  }

  /** Waits for a running hook to write its question, and returns the question's ID. */
  async waitForQuestionId(): Promise<string> {
    return RealWait.untilFound(
      async () => (await this.outbox()).questions[0]?.id,
      'the hook to write a question',
    );
  }

  /** Outlasts the waits of these helpers and stays under the test limit, so a slow runner fails a wait with its message instead of the router giving up first. */
  static readonly ROUTER_TIMEOUT_MS = 20_000;

  static readonly SESSION = RecordedPayloads.SESSION_ID;
  static readonly NOW = new Date('2026-12-04T10:00:00Z');

  static readonly RAW_QUESTIONS = [
    {
      question: 'Pick a color',
      header: 'Color',
      multiSelect: false,
      options: [
        { label: 'Red', description: 'Warm', preview: '#f00' },
        { label: 'Green', description: '' },
      ],
    },
    {
      question: 'Pick toppings',
      header: 'Toppings',
      multiSelect: true,
      options: [
        { label: 'Cheese', description: 'Dairy' },
        { label: 'Olives', description: 'Salty' },
      ],
    },
  ];
}
