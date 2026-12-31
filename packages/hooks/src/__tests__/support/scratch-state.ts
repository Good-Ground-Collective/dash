import { mkdtempSync } from 'node:fs';
import { mkdir, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  type AgentHeartbeat,
  agentHeartbeat,
} from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import { FakeIngest } from '#src/__tests__/support/fake-ingest.js';
import {
  type CodexPayload,
  CodexFixtures,
  type CodexRun,
} from '#src/__tests__/support/codex-fixtures.js';
import {
  type RecordedPayload,
  RecordedPayloads,
} from '#src/__tests__/support/recorded-payloads.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import { RelayConfig } from '#src/config/relay-config.js';
import type { HookHarness } from '#src/contracts/hook-harness.js';
import { FileHeartbeatHook } from '#src/services/heartbeat-hook/heartbeat-hook.js';
import { FileSessionLedger } from '#src/services/session-ledger/session-ledger.js';
import {
  type SessionState,
  sessionStateSchema,
} from '#src/services/session-ledger/session-state.js';

const scratchStatePropsSchema = z.object({
  pluginRoot: z
    .string()
    .optional()
    .describe('The folder the plugin runs from, passed to HooksConfig.'),
  taskId: z
    .string()
    .optional()
    .describe('The task the session serves, passed to HooksConfig.'),
  sandbox: z
    .string()
    .optional()
    .describe('Where that task runs, passed to HooksConfig.'),
});

/** A throwaway state directory with helpers to run hooks against it and read back the outbox. */
export class ScratchState {
  readonly directory: string;
  readonly config: HooksConfig;

  constructor(props: z.input<typeof scratchStatePropsSchema> = {}) {
    const { pluginRoot, taskId, sandbox } =
      scratchStatePropsSchema.parse(props);
    this.directory = mkdtempSync(path.join(tmpdir(), 'dash-hooks-'));
    this.config = new HooksConfig({
      stateDirectory: this.directory,
      mailboxRoot: path.join(this.directory, 'mailbox'),
      machine: 'test-machine',
      pluginRoot,
      taskId,
      sandbox,
    });
  }

  hook(): FileHeartbeatHook {
    return new FileHeartbeatHook({ config: this.config });
  }

  async run(
    command: string,
    payload: RecordedPayload,
    now = new Date('2026-11-27T09:30:00Z'),
    harness: HookHarness = 'claude-code',
  ): Promise<AgentHeartbeat | undefined> {
    return this.hook().handle({
      command,
      harness,
      stdin: JSON.stringify(payload),
      now,
    });
  }

  /** Replays a captured Codex run (or the given part of it) two minutes apart, and returns the session's heartbeat payloads. */
  async replayCodex(
    name: CodexRun,
    payloads: CodexPayload[] = CodexFixtures.run(name),
  ): Promise<AgentHeartbeat['payload'][]> {
    let clock = Date.parse('2026-11-28T17:00:00Z');
    for (const { command, payload } of payloads) {
      clock += 120_000;
      await this.run(command, payload, new Date(clock), 'codex');
    }

    const sessionId = payloads[0]?.payload.session_id ?? '';
    return (await this.heartbeats(sessionId)).map((beat) => beat.payload);
  }

  /** Writes `turns` prompt-then-stop pairs, two heartbeats each, as a session would. */
  async writeTurns(
    turns: number,
    sessionId: string = RecordedPayloads.SESSION_ID,
  ): Promise<void> {
    const paths = { cwd: this.directory, transcriptPath: 'unused' };
    for (let turn = 0; turn < turns; turn += 1) {
      for (const command of ['user-prompt-submit', 'stop'] as const) {
        await this.run(command, {
          ...RecordedPayloads.for(command, paths),
          session_id: sessionId,
        });
      }
    }
  }

  /** Fills the session's outbox with `count` heartbeats numbered from 0, without running a hook for each. */
  async writeHeartbeats(
    count: number,
    sessionId: string = RecordedPayloads.SESSION_ID,
  ): Promise<void> {
    await this.writeTurns(1, sessionId);
    const [template] = await this.heartbeats(sessionId);
    if (template === undefined) {
      throw new Error(
        `writeHeartbeats found no template heartbeat for session ${sessionId}`,
      );
    }
    const lines = Array.from({ length: count }, (_, seq) =>
      JSON.stringify({ ...template, payload: { ...template.payload, seq } }),
    );
    await writeFile(this.outboxPath(sessionId), `${lines.join('\n')}\n`);
  }

  /**
   * A relay configuration for the fake ingest at `url`. It polls every `pollMs`
   * when given and at the RelayConfig default (1 s) when omitted, and exits
   * soon after draining. Mission status is read at the RelayConfig default,
   * far beyond that, so one relay run makes one pass over the missions.
   */
  relayConfig(url: string, pollMs?: number): RelayConfig {
    return new RelayConfig({
      apiUrl: url,
      apiKey: FakeIngest.API_KEY,
      reporterName: FakeIngest.REPORTER,
      idleExitMs: 50,
      pollMs,
      answerPollMs: 20,
      presencePollMs: 40,
    });
  }

  /** Writes one envelope file into a session's mailbox outbox, as an agent would, and returns its path. */
  async writeEnvelope(
    sessionId: string,
    id: string,
    contents: string = JSON.stringify({ kind: 'agent.question', id }),
  ): Promise<string> {
    const outbox = new SessionMailbox({
      root: this.config.mailboxRoot,
      sessionId,
    }).outboxDirectory;
    await mkdir(outbox, { recursive: true });
    const file = path.join(outbox, `${id}.json`);
    await writeFile(file, contents);
    return file;
  }

  /** Makes the session's mailbox folder exist, as it does once the session has written anything. */
  async createSession(sessionId: string): Promise<SessionMailbox> {
    const mailbox = new SessionMailbox({
      root: this.config.mailboxRoot,
      sessionId,
    });
    await mkdir(mailbox.sessionDirectory, { recursive: true });
    return mailbox;
  }

  /** Records the bench daemon's service as installed, the way `bench-daemon install` does. */
  async installBenchService(): Promise<void> {
    const serviceUnit = path.join(this.directory, 'bench-daemon.service');
    await writeFile(serviceUnit, '');
    await writeFile(
      this.config.benchServicePath,
      JSON.stringify({ serviceUnit }),
    );
  }

  /** Removes what `bench-daemon uninstall` removes. */
  async uninstallBenchService(): Promise<void> {
    await rm(this.config.benchServicePath, { force: true });
  }

  /**
   * The relay lock reads a pid file older than the boot, by fake `Date` minus the uptime, as left over
   * and not held. A test that moves fake time on would put a freshly booted machine past that, so the
   * pid file is touched at the new fake time, as a relay that kept running on a real clock would.
   */
  async keepRelayLockRecent(): Promise<void> {
    const now = new Date();
    await utimes(this.config.relayPidPath, now, now).catch(() => {
      return;
    });
  }

  async relayLog(): Promise<string> {
    return readFile(this.config.relayLogPath, 'utf8').catch(() => '');
  }

  outboxPath(sessionId: string): string {
    return path.join(
      this.config.outboxDirectory,
      `${FileSessionLedger.fileStem(sessionId)}.jsonl`,
    );
  }

  /** What the session's hooks saved between processes, parsed with the session state schema. */
  async sessionState(sessionId: string): Promise<SessionState> {
    const text = await readFile(
      path.join(
        this.config.sessionsDirectory,
        `${FileSessionLedger.fileStem(sessionId)}.json`,
      ),
      'utf8',
    );
    return sessionStateSchema.parse(JSON.parse(text));
  }

  /** Every outbox line, each parsed with the standards schema so a bad line fails the test. */
  async heartbeats(sessionId: string): Promise<AgentHeartbeat[]> {
    const text = await readFile(this.outboxPath(sessionId), 'utf8').catch(
      () => '',
    );
    return text
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => agentHeartbeat.schema.parse(JSON.parse(line)));
  }

  async log(): Promise<string> {
    return readFile(this.config.logPath, 'utf8').catch(() => '');
  }

  async remove(): Promise<void> {
    await rm(this.directory, { recursive: true, force: true, maxRetries: 3 });
  }
}
