import { inspect } from 'node:util';

import { z } from 'zod';

import { HooksConfigFile } from '#src/config/hooks-config-file.js';
import { RelayConfig } from '#src/config/relay-config.js';
import { TeeConfigInvalidError } from '#src/errors.js';

const framingHeaders = new Set([
  'host',
  'content-type',
  'content-length',
  'content-encoding',
  'transfer-encoding',
  'connection',
]);

const upstreamSchema = z.object({
  url: z
    .url({ protocol: /^https?$/ })
    .refine((value) => {
      return (
        !URL.canParse(value) ||
        (new URL(value).username === '' && new URL(value).password === '')
      );
    }, 'must not carry credentials')
    .describe(
      'The upstream collector’s metrics endpoint, exactly as an exporter would be given it, such as `https://otel.example.com/v1/metrics`.',
    ),
  headers: z
    .record(
      z
        .string()
        .regex(/^[\w-]+$/)
        .refine(
          (name) => !framingHeaders.has(name.toLowerCase()),
          'is set by the tee',
        ),
      z.string().regex(/^[\x20-\x7e]*$/),
    )
    .default({})
    .describe(
      'Sent with every export to this upstream, such as an `Authorization` header. Printable ASCII only. Never logged.',
    ),
});

const teeSettingsSchema = z.object({
  port: z
    .int()
    .min(1)
    .max(65_535)
    .default(4318)
    .describe(
      'The local port Claude Code exports metrics to; 4318 is the OTLP/HTTP default.',
    ),
  upstreams: z
    .array(upstreamSchema)
    .default([])
    .describe(
      'Collectors that receive every export besides Dash. Each is best-effort and independent of the others.',
    ),
});

const teeConfigPropsSchema = z.object({
  relayConfig: z.instanceof(RelayConfig),
  port: z.int().min(0).max(65_535).default(4318),
  upstreams: z.array(upstreamSchema).default([]),
  idleExitMs: z
    .int()
    .nonnegative()
    .default(15 * 60_000)
    .describe(
      'How long a tee with nothing buffered waits for another export before it exits. The next hook starts it again.',
    ),
  maxBufferedBytes: z
    .int()
    .positive()
    .default(64 * 1024 * 1024)
    .describe(
      'The most the tee keeps for Dash while it is unreachable; past this the oldest exports are dropped.',
    ),
});

export type TeeConfigProps = z.input<typeof teeConfigPropsSchema>;

export type TeeUpstreamSettings = z.output<typeof upstreamSchema>;

/**
 * Where the local metrics tee listens and where it forwards. Dash is always an upstream, reached
 * with the relay's URL and key; `tee.upstreams` in `hooks.json` adds any number of others, each
 * with its own headers. A `hooks.json` without a `tee` section configures no tee. Headers stay out
 * of `JSON.stringify` and `console.log` output.
 */
export class TeeConfig {
  readonly relayConfig: RelayConfig;
  readonly port: number;
  readonly upstreams: readonly TeeUpstreamSettings[];
  readonly idleExitMs: number;
  readonly maxBufferedBytes: number;

  constructor(props: TeeConfigProps) {
    const valid = teeConfigPropsSchema.parse(props);

    this.relayConfig = valid.relayConfig;
    this.port = valid.port;
    this.upstreams = valid.upstreams;
    this.idleExitMs = valid.idleExitMs;
    this.maxBufferedBytes = valid.maxBufferedBytes;
  }

  /** Dash's OTLP metrics route, the value Claude Code's exporter would be given for Dash alone. */
  get dashMetricsUrl(): string {
    return `${this.relayConfig.apiBase}/api/agents/otlp/v1/metrics`;
  }

  /** The same tee reaching Dash through `relayConfig`, such as one whose base has since moved. */
  withRelayConfig(relayConfig: RelayConfig): TeeConfig {
    return new TeeConfig({
      relayConfig,
      port: this.port,
      upstreams: [...this.upstreams],
      idleExitMs: this.idleExitMs,
      maxBufferedBytes: this.maxBufferedBytes,
    });
  }

  toJSON() {
    return {
      port: this.port,
      dashMetricsUrl: this.dashMetricsUrl,
      upstreams: this.upstreams.map((upstream) => new URL(upstream.url).host),
    };
  }

  [inspect.custom]() {
    return this.toJSON();
  }

  /** The tee's configuration, or `undefined` when there is no relay configuration or no `tee` section, in which case no tee runs. */
  static async load(
    environment: NodeJS.ProcessEnv = process.env,
  ): Promise<TeeConfig | undefined> {
    const relayConfig = await RelayConfig.load(environment);
    if (relayConfig === undefined) {
      return undefined;
    }

    const configPath = RelayConfig.configPath(environment);
    const file = await HooksConfigFile.read(configPath);
    if (file?.tee === undefined) {
      return undefined;
    }

    const parsed = teeSettingsSchema.safeParse(file.tee);
    if (!parsed.success) {
      throw new TeeConfigInvalidError({
        configPath,
        fields: [
          ...new Set(
            parsed.error.issues.map((issue) => issue.path.join('.') || 'tee'),
          ),
        ],
      });
    }
    return new TeeConfig({ ...parsed.data, relayConfig });
  }
}
