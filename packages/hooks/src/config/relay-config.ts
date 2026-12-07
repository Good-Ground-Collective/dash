import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import path from 'node:path';
import { inspect } from 'node:util';

import { z } from 'zod';

import { HooksConfigFile } from '#src/config/hooks-config-file.js';
import { RelayConfigInvalidError } from '#src/errors.js';

const absolutePathSchema = z.string().regex(/^\//);

const relaySettingsSchema = z.object({
  apiUrl: z
    .url({ protocol: /^https?$/ })
    .refine((value) => {
      const url = new URL(value);
      return url.username === '' && url.password === '';
    }, 'must not carry credentials')
    .describe("Dash's API, such as `https://dash.example.com`."),
  apiKey: z
    .string()
    .regex(/^dash_[\x21-\x7e]+$/)
    .describe(
      'A service account key with `heartbeat:write`, printable ASCII only so it is safe in a header.',
    ),
  reporterName: z
    .string()
    .regex(/^[\w.-]+$/u)
    .max(100)
    .describe(
      'The agent name the key belongs to, such as `seth-laptop`. Heartbeats are reported under it.',
    ),
});

const relayEnvironmentSchema = z
  .object({
    DASH_API_URL: z.string().min(1).optional(),
    DASH_API_KEY: z.string().min(1).optional(),
    DASH_REPORTER_NAME: z.string().min(1).optional(),
    XDG_CONFIG_HOME: absolutePathSchema.optional().catch(undefined),
    DASH_RELAY_IDLE_MS: z.coerce
      .number()
      .int()
      .nonnegative()
      .optional()
      .catch(undefined)
      .describe(
        'How long a drained relay waits for more heartbeats before it exits.',
      ),
    DASH_RELAY_POLL_MS: z.coerce
      .number()
      .int()
      .positive()
      .optional()
      .catch(undefined)
      .describe('How often a caught-up relay looks for new outbox lines.'),
    DASH_RELAY_LEASE_RENEW_MS: z.coerce
      .number()
      .int()
      .positive()
      .optional()
      .catch(undefined)
      .describe('How often a running relay renews its reader lease.'),
    DASH_RELAY_LEASE_TTL_MS: z.coerce
      .number()
      .int()
      .positive()
      .optional()
      .catch(undefined)
      .describe('How long a running relay keeps its reader lease fresh for.'),
    DASH_RELAY_MISSION_POLL_MS: z.coerce
      .number()
      .int()
      .positive()
      .optional()
      .catch(undefined)
      .describe(
        'How often a relay asks flight-rules for the status of the missions running on this machine.',
      ),
  })
  .transform((env) => ({
    apiUrl: env.DASH_API_URL,
    apiKey: env.DASH_API_KEY,
    reporterName: env.DASH_REPORTER_NAME,
    configHome: env.XDG_CONFIG_HOME,
    idleExitMs: env.DASH_RELAY_IDLE_MS,
    pollMs: env.DASH_RELAY_POLL_MS,
    leaseRenewMs: env.DASH_RELAY_LEASE_RENEW_MS,
    leaseTtlMs: env.DASH_RELAY_LEASE_TTL_MS,
    missionPollMs: env.DASH_RELAY_MISSION_POLL_MS,
  }));

const relayConfigPropsSchema = relaySettingsSchema.extend({
  resolvedApiUrl: z
    .url({ protocol: /^https?$/ })
    .optional()
    .describe(
      'Where Mission Control is now, when it has moved from `apiUrl`. Every route is built from it.',
    ),
  idleExitMs: z.int().nonnegative().default(30_000),
  pollMs: z.int().positive().default(1_000),
  answerPollMs: z
    .int()
    .positive()
    .default(2_000)
    .describe(
      'How often a relay with an open question fetches the answers waiting for it.',
    ),
  presencePollMs: z
    .int()
    .positive()
    .default(10_000)
    .describe('How often a relay refreshes the cached "I\'m away" flag.'),
  leaseRenewMs: z
    .int()
    .positive()
    .default(10_000)
    .describe('How often a running relay renews its reader lease.'),
  leaseTtlMs: z
    .int()
    .positive()
    .default(60_000)
    .describe(
      'How long each renewal keeps the reader lease fresh for while the relay runs.',
    ),
  missionPollMs: z
    .int()
    .positive()
    .default(60_000)
    .describe(
      'The least time between two reads of `flight-rules mission status` for one mission.',
    ),
});

export type RelayConfigProps = z.input<typeof relayConfigPropsSchema>;

/**
 * Where the relay sends heartbeats and the key it sends them with. It comes from
 * `$XDG_CONFIG_HOME/dash/hooks.json` (falling back to `~/.config/dash/hooks.json`), which must be
 * readable by its owner only, and each `DASH_API_URL`, `DASH_API_KEY` or `DASH_REPORTER_NAME`
 * variable overrides its field. The key stays out of `JSON.stringify` and `console.log` output.
 */
export class RelayConfig {
  readonly apiUrl: string;
  readonly resolvedApiUrl: string | undefined;
  readonly apiKey: string;
  readonly reporterName: string;
  readonly idleExitMs: number;
  readonly pollMs: number;
  readonly answerPollMs: number;
  readonly presencePollMs: number;
  readonly leaseRenewMs: number;
  readonly leaseTtlMs: number;
  readonly missionPollMs: number;

  constructor(props: RelayConfigProps) {
    const valid = relayConfigPropsSchema.parse(props);

    this.apiUrl = valid.apiUrl;
    this.resolvedApiUrl = valid.resolvedApiUrl;
    this.apiKey = valid.apiKey;
    this.reporterName = valid.reporterName;
    this.idleExitMs = valid.idleExitMs;
    this.pollMs = valid.pollMs;
    this.answerPollMs = valid.answerPollMs;
    this.presencePollMs = valid.presencePollMs;
    this.leaseRenewMs = valid.leaseRenewMs;
    this.leaseTtlMs = valid.leaseTtlMs;
    this.missionPollMs = valid.missionPollMs;
  }

  /** The address requests go to: `apiUrl`, unless Mission Control has moved. */
  get apiBase(): string {
    return (this.resolvedApiUrl ?? this.apiUrl).replace(/\/+$/, '');
  }

  /** The batch ingest route for this reporter. */
  get batchUrl(): string {
    return `${this.reporterUrl}/heartbeats/batch`;
  }

  /** The routes for this reporter all start here. */
  get reporterUrl(): string {
    return `${this.apiBase}/api/agents/${encodeURIComponent(this.reporterName)}`;
  }

  /** The mailbox route for this reporter. */
  get mailboxUrl(): string {
    return `${this.reporterUrl}/mailbox`;
  }

  /** The inbox feed: the answers, `artifact.status` verdicts and `artifact.comment` comments waiting for this reporter's agents. */
  get inboxUrl(): string {
    return `${this.reporterUrl}/inbox`;
  }

  /** Where the reporter acknowledges the inbox items it has written to an inbox. */
  get inboxAckUrl(): string {
    return `${this.inboxUrl}/ack`;
  }

  /** Where the stop requests made in Dash wait for this reporter to fetch them. */
  get stopsUrl(): string {
    return `${this.mailboxUrl}/stops`;
  }

  /** Where the reporter acknowledges the stop requests it has written to an inbox. */
  get stopsAckUrl(): string {
    return `${this.stopsUrl}/ack`;
  }

  /** Where mission status snapshots are reported. */
  get missionsUrl(): string {
    return `${this.reporterUrl}/missions`;
  }

  /** Where the owner's "I'm away" flag is read. */
  get presenceUrl(): string {
    return `${this.reporterUrl}/presence`;
  }

  /**
   * Identifies this URL, reporter and key without revealing the key, so a refused key is remembered until it changes.
   * It hashes the configured `apiUrl`, not the resolved one: the key is the same after Mission Control moves, so a refused key stays remembered.
   */
  get fingerprint(): string {
    return createHash('sha256')
      .update(`${this.apiUrl}\n${this.reporterName}\n${this.apiKey}`)
      .digest('hex');
  }

  /** Where artifact content with this lowercase hex digest is checked for, with `HEAD`, and uploaded, with `PUT`. */
  artifactUrl(sha256: string): string {
    return `${this.reporterUrl}/artifacts/${encodeURIComponent(sha256)}`;
  }

  /** The same configuration sending to `resolvedApiUrl`; `apiUrl` stays what the person configured. */
  withResolvedApiUrl(resolvedApiUrl: string): RelayConfig {
    return new RelayConfig({
      apiUrl: this.apiUrl,
      apiKey: this.apiKey,
      reporterName: this.reporterName,
      idleExitMs: this.idleExitMs,
      pollMs: this.pollMs,
      answerPollMs: this.answerPollMs,
      presencePollMs: this.presencePollMs,
      leaseRenewMs: this.leaseRenewMs,
      leaseTtlMs: this.leaseTtlMs,
      missionPollMs: this.missionPollMs,
      resolvedApiUrl,
    });
  }

  toJSON() {
    return {
      apiUrl: this.apiUrl,
      reporterName: this.reporterName,
      idleExitMs: this.idleExitMs,
      pollMs: this.pollMs,
      answerPollMs: this.answerPollMs,
      presencePollMs: this.presencePollMs,
      leaseRenewMs: this.leaseRenewMs,
      leaseTtlMs: this.leaseTtlMs,
      missionPollMs: this.missionPollMs,
    };
  }

  [inspect.custom]() {
    return this.toJSON();
  }

  /** The configuration file's path for this environment. */
  static configPath(environment: NodeJS.ProcessEnv = process.env): string {
    const configHome =
      relayEnvironmentSchema.parse(environment).configHome ??
      path.join(homedir(), '.config');
    return path.join(configHome, 'dash', 'hooks.json');
  }

  /** The relay's configuration, or `undefined` when nothing configures it, in which case no relay runs. */
  static async load(
    environment: NodeJS.ProcessEnv = process.env,
  ): Promise<RelayConfig | undefined> {
    const env = relayEnvironmentSchema.parse(environment);
    const configPath = RelayConfig.configPath(environment);
    const file = await HooksConfigFile.read(configPath);

    const settings = {
      apiUrl: env.apiUrl ?? file?.apiUrl,
      apiKey: env.apiKey ?? file?.apiKey,
      reporterName: env.reporterName ?? file?.reporterName,
    };
    if (Object.values(settings).every((value) => value === undefined)) {
      return undefined;
    }

    const parsed = relaySettingsSchema.safeParse(settings);
    if (!parsed.success) {
      throw new RelayConfigInvalidError({
        configPath,
        fields: [
          ...new Set(parsed.error.issues.map((issue) => issue.path.join('.'))),
        ],
      });
    }
    return new RelayConfig({
      ...parsed.data,
      idleExitMs: env.idleExitMs,
      pollMs: env.pollMs,
      leaseRenewMs: env.leaseRenewMs,
      leaseTtlMs: env.leaseTtlMs,
      missionPollMs: env.missionPollMs,
    });
  }
}
