import { homedir, hostname } from 'node:os';
import path from 'node:path';

import { taskOpenStringMax } from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

const absolutePathSchema = z.string().regex(/^\//);

const environmentSchema = z
  .object({
    DASH_STATE_DIR: absolutePathSchema
      .optional()
      .catch(undefined)
      .describe(
        'Overrides the whole state directory: outbox, sessions and log; ignored unless absolute.',
      ),
    AGENTIC_STATE_DIR: z.string().optional(),
    XDG_STATE_HOME: absolutePathSchema
      .optional()
      .catch(undefined)
      .describe('The XDG base directory for state; ignored unless absolute.'),
    CLAUDE_PLUGIN_ROOT: absolutePathSchema
      .optional()
      .catch(undefined)
      .describe(
        'The folder Claude Code runs the dash-heartbeats plugin from; ignored unless absolute.',
      ),
    FLIGHT_RULES_HOME: absolutePathSchema
      .optional()
      .catch(undefined)
      .describe(
        "Where flight-rules keeps its own state, including each session's mission marker; ignored unless absolute.",
      ),
    DASH_TASK_ID: z
      .string()
      .min(1)
      .max(256)
      .optional()
      .catch(undefined)
      .describe(
        'The task a Dash task runner started this session for. Set, the session is a task session: heartbeats carry it and the permission hook stands aside.',
      ),
    DASH_TASK_SANDBOX: z
      .string()
      .min(1)
      .max(taskOpenStringMax)
      .optional()
      .catch(undefined)
      .describe(
        "Where the session's task runs, such as `container` or `host`, set by the bench daemon. Reports carry it.",
      ),
    DASH_OUTBOX_RETENTION_DAYS: z.coerce
      .number()
      .int()
      .positive()
      .default(7)
      .catch(7)
      .describe('How many days an untouched session outbox file is kept.'),
  })
  .transform((env) => ({
    stateDirectory: env.DASH_STATE_DIR,
    xdgStateHome: env.XDG_STATE_HOME,
    agenticStateDirectory: env.AGENTIC_STATE_DIR,
    outboxRetentionDays: env.DASH_OUTBOX_RETENTION_DAYS,
    pluginRoot: env.CLAUDE_PLUGIN_ROOT,
    flightRulesHome: env.FLIGHT_RULES_HOME,
    taskId: env.DASH_TASK_ID,
    sandbox: env.DASH_TASK_SANDBOX,
  }));

const hooksConfigPropsSchema = z.object({
  stateDirectory: z
    .string()
    .min(1)
    .describe(
      'Holds `outbox/`, `sessions/` and `hooks.log`. Defaults to `$XDG_STATE_HOME/dash`.',
    ),
  mailboxRoot: z
    .string()
    .startsWith('/')
    .describe(
      "The folder holding every session's mailbox, as `SessionMailbox.root` resolves it.",
    ),
  outboxRetentionDays: z.int().positive().default(7),
  sessionRetentionDays: z
    .int()
    .positive()
    .default(180)
    .describe(
      'Session counters outlive the outbox so a session resumed weeks later keeps counting up.',
    ),
  livenessIntervalMs: z
    .int()
    .nonnegative()
    .default(60_000)
    .describe(
      'The least time between two `working` liveness heartbeats from tool calls in one session.',
    ),
  machine: z.string().min(1).max(256).optional(),
  pluginRoot: z
    .string()
    .startsWith('/')
    .optional()
    .describe(
      'The folder the plugin runs from, which names the plugin version heartbeats report.',
    ),
  flightRulesHome: z
    .string()
    .startsWith('/')
    .optional()
    .describe(
      "flight-rules' home folder, whose `missions/markers/` holds each session's mission marker. Leave out where flight-rules' state must not be read.",
    ),
  flightRulesLegacyStateHome: z
    .string()
    .startsWith('/')
    .optional()
    .describe(
      "The XDG state folder older flight-rules versions kept markers under, in `flight-rules/missions/`. Leave out where flight-rules' state must not be read.",
    ),
  taskId: z
    .string()
    .min(1)
    .max(256)
    .optional()
    .describe(
      'The task this session serves, when a task runner started it. Heartbeats carry it, and permission prompts are left to the runner.',
    ),
  sandbox: z
    .string()
    .min(1)
    .max(taskOpenStringMax)
    .optional()
    .describe("Where the session's task runs, when the runner says."),
});

export type HooksConfigProps = z.input<typeof hooksConfigPropsSchema>;

/** Where the hooks keep their state and how long they keep it. */
export class HooksConfig {
  readonly stateDirectory: string;
  readonly mailboxRoot: string;
  readonly outboxRetentionDays: number;
  readonly sessionRetentionDays: number;
  readonly livenessIntervalMs: number;
  readonly machine: string | undefined;
  readonly pluginRoot: string | undefined;
  readonly flightRulesHome: string | undefined;
  readonly flightRulesLegacyStateHome: string | undefined;
  readonly taskId: string | undefined;
  readonly sandbox: string | undefined;

  constructor(props: HooksConfigProps) {
    const valid = hooksConfigPropsSchema.parse(props);

    this.stateDirectory = valid.stateDirectory;
    this.mailboxRoot = valid.mailboxRoot;
    this.outboxRetentionDays = valid.outboxRetentionDays;
    this.sessionRetentionDays = valid.sessionRetentionDays;
    this.livenessIntervalMs = valid.livenessIntervalMs;
    this.machine = valid.machine;
    this.pluginRoot = valid.pluginRoot;
    this.flightRulesHome = valid.flightRulesHome;
    this.flightRulesLegacyStateHome = valid.flightRulesLegacyStateHome;
    this.taskId = valid.taskId;
    this.sandbox = valid.sandbox;
  }

  /** Where flight-rules writes one mission marker per session; undefined when this config must not read flight-rules' state. */
  get flightRulesMarkersDirectory(): string | undefined {
    return this.flightRulesHome === undefined
      ? undefined
      : path.join(this.flightRulesHome, 'missions', 'markers');
  }

  /** Where older flight-rules versions wrote their markers; undefined when this config must not read flight-rules' state. */
  get flightRulesLegacyMarkersDirectory(): string | undefined {
    return this.flightRulesLegacyStateHome === undefined
      ? undefined
      : path.join(this.flightRulesLegacyStateHome, 'flight-rules', 'missions');
  }

  /** One JSONL file per session, appended to by the hooks and read by the relay. */
  get outboxDirectory(): string {
    return path.join(this.stateDirectory, 'outbox');
  }

  /** One small JSON file per session holding its `seq` counter; the relay reads it only to see whether the session has ended. */
  get sessionsDirectory(): string {
    return path.join(this.stateDirectory, 'sessions');
  }

  /** One owner-only JSON file per session that has started a mission, naming the mission's scope for the forwarders. */
  get missionsDirectory(): string {
    return path.join(this.stateDirectory, 'missions');
  }

  /** One JSON file per running mission holding the copy of its notes the bench daemon keeps; a missing folder means no bench daemon here. */
  get missionMemoryDirectory(): string {
    return path.join(this.stateDirectory, 'mission-memory');
  }

  /** One owner-only JSON file per routed `AskUserQuestion` the hook withdrew, in a folder per session, removed once the owner's answer in the terminal has been sent, or by the SessionStart retention pass after `outboxRetentionDays` when no answer came. */
  get withdrawnAsksDirectory(): string {
    return path.join(this.stateDirectory, 'withdrawn-asks');
  }

  /** One owner-only JSON file per Claude Code process whose Dash tool server is running, named for that process's ID. */
  get toolServersDirectory(): string {
    return path.join(this.stateDirectory, 'tool-servers');
  }

  get logPath(): string {
    return path.join(this.stateDirectory, 'hooks.log');
  }

  /** Where `dash-hooks` remembers that Mission Control moved, so later processes use the new address without asking. */
  get apiBaseCachePath(): string {
    return path.join(this.stateDirectory, 'api-base.json');
  }

  /** One JSON file per session recording how much of its outbox Mission Control has acknowledged. */
  get relayCursorsDirectory(): string {
    return path.join(this.stateDirectory, 'relay');
  }

  /**
   * The questions the relay has delivered and not yet seen settled. Kept beside `relay/`, not in it:
   * the relay deletes every JSON file there that is not a live session's cursor.
   */
  get openQuestionsPath(): string {
    return path.join(this.stateDirectory, 'relay-open-questions.json');
  }

  /**
   * The artifact content hashes Mission Control is known to hold, so the relay skips a `HEAD` for them.
   * Kept beside `relay/`, not in it, for the same reason as `openQuestionsPath`.
   */
  get confirmedArtifactsPath(): string {
    return path.join(this.stateDirectory, 'relay-confirmed-artifacts.json');
  }

  /** The owner's "I'm away" flag as Mission Control last reported it, cached for the hooks. */
  get awayCachePath(): string {
    return path.join(this.stateDirectory, 'away.json');
  }

  /** Holds the running relay's process ID, so hooks start one only when none is running. */
  get relayPidPath(): string {
    return path.join(this.stateDirectory, 'relay.pid');
  }

  /**
   * Written by the bench daemon while it wants the running relay to hand sending over: it names
   * the daemon's process ID, and the relay finishes its batch in flight and exits.
   */
  get relayTakeoverPath(): string {
    return path.join(this.stateDirectory, 'relay.takeover');
  }

  /**
   * Written by `bench-daemon install` and removed by `bench-daemon uninstall`; it names the daemon's
   * service file. While both exist the daemon is the only sender on this machine.
   */
  get benchServicePath(): string {
    return path.join(this.stateDirectory, 'bench-daemon.json');
  }

  /** Written when Mission Control refuses the relay's key, so hooks stop starting a relay that would be refused again. */
  get relayHaltPath(): string {
    return path.join(this.stateDirectory, 'relay-halted.json');
  }

  get relayLogPath(): string {
    return path.join(this.stateDirectory, 'relay.log');
  }

  /** One file per metrics export Dash hasn't acknowledged, kept by the tee. */
  get teeBufferDirectory(): string {
    return path.join(this.stateDirectory, 'tee');
  }

  /** Holds the running tee's process ID, so hooks start one only when none is running. */
  get teePidPath(): string {
    return path.join(this.stateDirectory, 'tee.pid');
  }

  get teeLogPath(): string {
    return path.join(this.stateDirectory, 'tee.log');
  }

  /** Reads the process environment; a value that doesn't parse falls back to its default rather than failing the hook. */
  static fromEnvironment(
    environment: NodeJS.ProcessEnv = process.env,
  ): HooksConfig {
    const env = environmentSchema.parse(environment);

    return new HooksConfig({
      stateDirectory: HooksConfig.resolveStateDirectory(env),
      mailboxRoot: SessionMailbox.root(
        {
          AGENTIC_STATE_DIR: env.agenticStateDirectory,
          XDG_STATE_HOME: env.xdgStateHome,
        },
        homedir(),
      ),
      outboxRetentionDays: env.outboxRetentionDays,
      machine: hostname().slice(0, 256) || undefined,
      pluginRoot: env.pluginRoot,
      flightRulesHome: HooksConfig.absoluteOrUndefined(
        env.flightRulesHome ?? path.join(homedir(), '.flight-rules'),
      ),
      flightRulesLegacyStateHome: HooksConfig.absoluteOrUndefined(
        HooksConfig.resolveStateHome(env),
      ),
      taskId: env.taskId,
      sandbox: env.sandbox,
    });
  }

  /**
   * Where `hooks.log` is for this environment, worked out without the mailbox root so a failure to
   * find the mailbox can still be logged. `undefined` when the state directory is not absolute,
   * since a log written relative to the working directory would land in someone's project.
   */
  static logPathFromEnvironment(
    environment: NodeJS.ProcessEnv = process.env,
  ): string | undefined {
    const stateDirectory = HooksConfig.resolveStateDirectory(
      environmentSchema.parse(environment),
    );

    return path.isAbsolute(stateDirectory)
      ? path.join(stateDirectory, 'hooks.log')
      : undefined;
  }

  private static resolveStateDirectory(
    env: z.output<typeof environmentSchema>,
  ): string {
    return (
      env.stateDirectory ?? path.join(HooksConfig.resolveStateHome(env), 'dash')
    );
  }

  /**
   * The folder, or `undefined` when it is relative, which happens when `HOME` is. flight-rules'
   * state is then not read, and the hooks still start.
   */
  private static absoluteOrUndefined(folder: string): string | undefined {
    return path.isAbsolute(folder) ? folder : undefined;
  }

  private static resolveStateHome(
    env: z.output<typeof environmentSchema>,
  ): string {
    return env.xdgStateHome ?? path.join(homedir(), '.local', 'state');
  }
}
