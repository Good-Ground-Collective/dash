import { spawnSync } from 'node:child_process';
import { mkdir, rm, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { AskScenario } from '#src/__tests__/support/ask-scenario/ask-scenario.js';
import {
  type HookRun,
  HookProcess,
} from '#src/__tests__/support/hook-process/hook-process.js';
import { PermissionScenario } from '#src/__tests__/support/permission-scenario/permission-scenario.js';
import { RecordedPayloads } from '#src/__tests__/support/recorded-payloads.js';
import { RecordingHookLog } from '#src/__tests__/support/recording-hook-log/recording-hook-log.js';
import { ClaudeProcessConfig } from '#src/config/claude-process-config.js';
import { ClaudeSettingsConfig } from '#src/config/claude-settings-config.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import { AskRedirect } from '#src/services/ask-redirect/ask-redirect.js';
import {
  DashSessionRule,
  type DashSessionRuleProps,
} from '#src/services/dash-session-rule/dash-session-rule.js';
import type { JsonValue } from '#src/services/permission-router/tool-call/json-value.js';
import { FlightRulesMarkerReader } from '#src/services/running-mission/flight-rules-marker-reader.js';
import { FileToolServerRegistry } from '#src/services/tool-server-registry/tool-server-registry.js';

const payloadSchema = z.record(z.string(), z.json());

/** Which of Claude Code's settings files a test writes. */
export type SettingsFile = 'user' | 'project' | 'local';

/**
 * A scratch session that can be a mission, with a Dash tool server running or not, and the ways to ask whether its
 * `AskUserQuestion` is turned away, in this process or in a real `dash-hooks` process. The tool server is this process.
 */
export class RedirectScenario extends PermissionScenario {
  readonly log = new RecordingHookLog();
  readonly flightRulesHome = path.join(this.state.directory, 'flight-rules');
  readonly claudeDirectory = path.join(this.state.directory, 'claude');
  readonly hooksConfig = new HooksConfig({
    stateDirectory: this.state.directory,
    mailboxRoot: this.state.config.mailboxRoot,
    machine: 'test-machine',
    flightRulesHome: this.flightRulesHome,
  });

  /** Records this process as the tool server of the Claude Code process the scenario's hooks run under. */
  registerToolServer(): void {
    new FileToolServerRegistry({ config: this.hooksConfig }).register(
      RedirectScenario.CLAUDE_PID,
    );
  }

  /** Records a tool server whose process has already exited. */
  async registerDeadToolServer(): Promise<void> {
    const exited = spawnSync(process.execPath, ['-e', '']).pid;

    await mkdir(this.hooksConfig.toolServersDirectory, { recursive: true });
    await writeFile(
      path.join(
        this.hooksConfig.toolServersDirectory,
        `${RedirectScenario.CLAUDE_PID}.json`,
      ),
      JSON.stringify({
        claudePid: RedirectScenario.CLAUDE_PID,
        serverPid: exited,
        startedAt: new Date().toISOString(),
      }),
    );
  }

  /** Makes the tool server's record older than the last boot, as one left over from before it is. */
  async ageToolServerRecord(): Promise<void> {
    const old = new Date(0);

    await utimes(
      path.join(
        this.hooksConfig.toolServersDirectory,
        `${RedirectScenario.CLAUDE_PID}.json`,
      ),
      old,
      old,
    );
  }

  /** Writes flight-rules' marker for the session, as `flight-rules mission start` does. */
  async startMission(): Promise<void> {
    await mkdir(this.markers(), { recursive: true });
    await writeFile(
      this.markerFile(),
      JSON.stringify({
        v: 1,
        harness: 'claude-code',
        sessionId: AskScenario.SESSION,
        scope: 'epic',
        id: '978',
        startedAt: '2026-12-06T14:00:00Z',
        consecutiveBlocks: 0,
      }),
    );
  }

  /** Removes the marker, as flight-rules does when a mission stops or completes. The marker folder stays. */
  async endMission(): Promise<void> {
    await rm(this.markerFile());
  }

  /** The rule as the hook builds it, reading this scenario's scratch state and the tool server record under its Claude Code process. */
  rule(overrides: Partial<DashSessionRuleProps> = {}): DashSessionRule {
    return new DashSessionRule({
      config: this.hooksConfig,
      claude: new ClaudeProcessConfig({
        claudePid: RedirectScenario.CLAUDE_PID,
      }),
      log: this.log,
      ...overrides,
    });
  }

  /** The redirect as the hook builds it; `deliverable` (default true) gives it a relay configuration that can send. */
  redirect(
    props: { rule?: DashSessionRule; deliverable?: boolean } = {},
  ): AskRedirect {
    return new AskRedirect({
      config: this.hooksConfig,
      relayConfig:
        props.deliverable === false
          ? undefined
          : this.state.relayConfig('http://127.0.0.1:9'),
      rule: props.rule ?? this.rule(),
      log: this.log,
    });
  }

  /** A subagent's `PreToolUse`: the parent's session and the subagent's own `agent_id`. */
  subagentStdin(): string {
    return JSON.stringify({
      ...payloadSchema.parse(JSON.parse(this.stdin())),
      agent_id: 'agent-7',
      agent_type: 'general-purpose',
    });
  }

  /** Writes the person's, the project's or the project's local Claude Code settings. */
  async writeSettings(
    which: SettingsFile,
    settings: Record<string, JsonValue>,
  ): Promise<void> {
    await this.writeSettingsText(which, JSON.stringify(settings));
  }

  /** Writes the settings file with `text` as it is, which need not be settings, or even JSON. */
  async writeSettingsText(which: SettingsFile, text: string): Promise<void> {
    const file =
      which === 'user'
        ? path.join(this.claudeDirectory, 'settings.json')
        : path.join(
            this.workspace,
            '.claude',
            which === 'project' ? 'settings.json' : 'settings.local.json',
          );

    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, text);
  }

  /** The settings the scenario's note reads, in its scratch folders. */
  settings(): ClaudeSettingsConfig {
    return new ClaudeSettingsConfig({ userDirectory: this.claudeDirectory });
  }

  /** The `session-start` hook stdin for a source such as `resume`, from the scratch checkout. */
  sessionStartStdin(source: string): string {
    return JSON.stringify({
      ...RecordedPayloads.for('session-start', {
        cwd: this.workspace,
        transcriptPath: 'unused',
      }),
      source,
    });
  }

  /**
   * Runs the real `dash-hooks` for `command` as a Claude Code session in the scratch state. The bench
   * daemon counts as installed, so mail can be delivered and no relay starts. Nothing of the real
   * environment reaches it: its settings, home and flight-rules folders are all in the scratch state.
   */
  async runHook(props: {
    command: string;
    stdin: string;
    harness?: 'claude-code' | 'codex';
    env?: Record<string, string>;
  }): Promise<HookRun> {
    await this.state.installBenchService();

    return HookProcess.run({
      stateDirectory: this.state.directory,
      command: props.command,
      args: [props.command, '--harness', props.harness ?? 'claude-code'],
      stdin: props.stdin,
      env: {
        AGENTIC_STATE_DIR: this.state.config.mailboxRoot,
        FLIGHT_RULES_HOME: this.flightRulesHome,
        CLAUDE_CONFIG_DIR: this.claudeDirectory,
        CLAUDE_PID: String(RedirectScenario.CLAUDE_PID),
        ...props.env,
      },
    });
  }

  private markers(): string {
    return path.join(this.flightRulesHome, 'missions', 'markers');
  }

  private markerFile(): string {
    return path.join(
      this.markers(),
      FlightRulesMarkerReader.fileName({
        harness: 'claude-code',
        sessionId: AskScenario.SESSION,
      }),
    );
  }

  static readonly CLAUDE_PID = 424_242;
}
