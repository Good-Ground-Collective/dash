import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { AgentAnswer } from '@good-ground-collective/agentic-communication-standards';

import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';
import { HookProcess } from '#src/__tests__/support/hook-process/hook-process.js';
import type { HookRun } from '#src/__tests__/support/hook-process/hook-process.js';
import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { RecordedPayloads } from '#src/__tests__/support/recorded-payloads.js';
import type { JsonValue } from '#src/services/permission-router/tool-call/json-value.js';
import {
  MailboxPermissionRouter,
  type PermissionRouterProps,
} from '#src/services/permission-router/permission-router.js';
import type { PermissionInvocation } from '#src/services/permission-router/permission-invocation.js';
import { PermissionDispatch } from '#src/cli/permission-dispatch.js';
import { ClaudeProcessConfig } from '#src/config/claude-process-config.js';
import type { RelayConfig } from '#src/config/relay-config.js';

/** What Dash writes back for a permission ask. */
export interface DashDecision {
  decision?: AgentAnswer['payload']['decision'];
  answers?: AgentAnswer['payload']['answers'];
  outcome?: 'answered' | 'cancelled' | 'refused';
}

/** A scratch state with a checkout, and helpers to play Dash's side of a hook-routed Claude Code permission prompt. */
export class PermissionScenario extends AskScenario {
  readonly relayConfig: RelayConfig =
    this.state.relayConfig('http://127.0.0.1:9');

  private readonly asked = new Set<string>();

  permissionRouter(
    timing: Partial<PermissionRouterProps> = {},
  ): MailboxPermissionRouter {
    return new MailboxPermissionRouter({
      config: this.state.config,
      claude: new ClaudeProcessConfig({ attended: true }),
      pollIntervalMs: 20,
      timeoutMs: AskScenario.ROUTER_TIMEOUT_MS,
      waitMs: AskScenario.ROUTER_TIMEOUT_MS,
      withdrawMarginMs: 0,
      ...timing,
    });
  }

  /** The `permission-request` stdin for a Bash command, or the given tool and input. */
  permissionStdin(
    overrides: {
      toolName?: string;
      toolInput?: Record<string, JsonValue>;
      cwd?: string;
      event?: 'permission-request' | 'post-tool-use' | 'post-tool-use-failure';
      extra?: Record<string, JsonValue>;
    } = {},
  ): string {
    const paths = {
      cwd: overrides.cwd ?? this.workspace,
      transcriptPath: 'unused',
    };
    return JSON.stringify({
      ...RecordedPayloads.for(overrides.event ?? 'permission-request', paths),
      tool_name: overrides.toolName ?? 'Bash',
      tool_input: overrides.toolInput ?? PermissionScenario.TOUCH,
      ...overrides.extra,
    });
  }

  permissionInvocation(
    overrides: Partial<PermissionInvocation> = {},
  ): PermissionInvocation {
    return {
      command: 'permission-request',
      harness: 'claude-code',
      stdin: this.permissionStdin(),
      relayConfig: this.relayConfig,
      ...overrides,
    };
  }

  /** Asks, and when the ask lands in the outbox runs `respond` with its ID, as Dash would after the relay forwards it. */
  askPermission(
    respond: (questionId: string) => Promise<void>,
    options: {
      subject?: MailboxPermissionRouter;
      stdin?: string;
      interrupt?: AbortSignal;
    } = {},
  ) {
    return (options.subject ?? this.permissionRouter()).ask({
      stdin: options.stdin ?? this.permissionStdin(),
      interrupt: options.interrupt,
      now: AskScenario.NOW,
      onQuestionWritten: async () => {
        const { questions } = await this.outbox();
        const fresh = questions.find(({ id }) => !this.asked.has(id));
        this.asked.add(fresh?.id ?? '');
        await respond(fresh?.id ?? '');
      },
    });
  }

  /** Writes Dash's answer to a permission ask the way Dash does, a temp dot-file and then a rename. */
  async decide(questionId: string, given: DashDecision): Promise<string> {
    const mailbox = await this.mailbox();
    const file = mailbox.answerFile(questionId);
    const temporary = path.join(
      mailbox.inboxDirectory,
      `.${path.basename(file)}.tmp`,
    );

    await mkdir(mailbox.inboxDirectory, { recursive: true });
    await writeFile(
      temporary,
      JSON.stringify({
        schemaVersion: '1.2',
        kind: 'agent.answer',
        id: '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c56',
        emittedAt: AskScenario.NOW.toISOString(),
        payload: {
          questionId,
          sessionId: AskScenario.SESSION,
          outcome: given.outcome ?? 'answered',
          answeredIn: 'dash',
          answers: given.answers ?? [],
          decision: given.decision,
        },
      }),
    );
    await rename(temporary, file);

    return file;
  }

  /** Runs the real `dash-hooks <command>` process, in a session a person attends unless `attended` says `0` or leaves the variable `unset`. `relayConfigured` (default true) sets this package's relay environment; `benchDaemon` (default true) installs the bench daemon's marker, so a routed prompt is held but no relay starts. */
  async runPermissionProcess(
    props: {
      command?: string;
      stdin?: string;
      onStart?: Parameters<typeof HookProcess.run>[0]['onStart'];
      relayConfigured?: boolean;
      benchDaemon?: boolean;
      attended?: '0' | '1' | 'unset';
    } = {},
  ): Promise<HookRun> {
    if (props.benchDaemon !== false) {
      await this.state.installBenchService();
    }

    const attended = props.attended ?? '1';
    const folder = { AGENTIC_STATE_DIR: this.state.config.mailboxRoot };
    const mailbox =
      attended === 'unset'
        ? folder
        : { ...folder, CLAUDE_CODE_SESSION_ATTENDED: attended };
    const env =
      props.relayConfigured === false
        ? mailbox
        : {
            ...mailbox,
            DASH_API_URL: 'http://127.0.0.1:9',
            DASH_API_KEY: 'dash_dev_test-key-value',
            DASH_REPORTER_NAME: 'test-bench',
          };

    return HookProcess.run({
      onStart: props.onStart,
      stateDirectory: this.state.directory,
      command: props.command ?? 'permission-request',
      stdin: props.stdin ?? this.permissionStdin({ cwd: this.state.directory }),
      env,
    });
  }

  /** Runs the hook's whole hold for a permission prompt in this process, as `dash-hooks permission-request` does once the prompt is routed; `timing` shortens its waits. */
  dispatchAsk(timing: Partial<PermissionRouterProps>): Promise<void> {
    const deadline = setTimeout(() => undefined, 60_000);

    deadline.unref();

    return PermissionDispatch.ask({
      config: this.state.config,
      invocation: {
        command: 'permission-request',
        harness: 'claude-code',
        stdin: this.permissionStdin(),
      },
      deadline,
      startRelay: () => undefined,
      timing: { pollIntervalMs: 20, withdrawMarginMs: 0, ...timing },
    });
  }

  /** Dash's side of a failing ask: an answer file that is not an `agent.answer`. */
  async garbleAnswer(questionId: string): Promise<void> {
    const mailbox = await this.mailbox();
    const temporary = path.join(mailbox.inboxDirectory, '.garbled.tmp');

    await mkdir(mailbox.inboxDirectory, { recursive: true });
    await writeFile(temporary, '{"not":"an answer"}');
    await rename(temporary, mailbox.answerFile(questionId));
  }

  /** Waits for the withdrawal the hook wrote, and returns its file in the outbox, where the relay would find it. */
  async waitForWithdrawal(): Promise<string> {
    const withdrawalId = await RealWait.untilFound(
      async () => (await this.outbox()).answers[0]?.id,
      'the hook to write a withdrawal',
    );

    return (await this.mailbox()).outboxFile(withdrawalId);
  }

  /** The text of each question heartbeat the session has written. */
  async questionTexts(): Promise<(string | undefined)[]> {
    return (await this.questionHeartbeats()).map(
      ({ payload }) => payload.question?.text,
    );
  }

  /** The question heartbeats the session has written. */
  async questionHeartbeats() {
    return (await this.state.heartbeats(AskScenario.SESSION)).filter(
      ({ payload }) => payload.status === 'question',
    );
  }

  /** The hook as Claude Code runs it when the tool has run: `post-tool-use`, or `post-tool-use-failure` for a failed tool. */
  toolRan(
    overrides: Parameters<PermissionScenario['permissionStdin']>[0] = {},
  ) {
    const event = overrides.event ?? 'post-tool-use';

    return {
      command: event,
      harness: 'claude-code' as const,
      stdin: this.permissionStdin({ ...overrides, event }),
    };
  }

  /** The tool's own `PostToolUse` closing the ask, as when the person answered Yes in the terminal. */
  async closeAskAsToolRan(): Promise<void> {
    await PermissionDispatch.closeWhenToolRan({
      config: this.state.config,
      invocation: this.toolRan(),
      startRelay: () => undefined,
    });
  }

  /** Waits until the outbox holds `count` asks, and returns them. */
  async waitForQuestions(count: number) {
    return RealWait.untilFound(async () => {
      const { questions } = await this.outbox();
      return questions.length >= count ? questions : undefined;
    }, `${count} ask(s) to be written to the outbox`);
  }

  static readonly FALLBACK_TEXT = 'Claude needs your permission to use Bash';

  static readonly TOUCH = { command: 'touch ~/probe', description: 'Probe' };
}
