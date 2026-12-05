import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import type { RelayConfig } from '#src/config/relay-config.js';
import {
  type ApiBaseCache,
  FileApiBaseCache,
} from '#src/services/api-base-resolver/api-base-cache.js';
import { MovedMissionControl } from '#src/services/api-base-resolver/moved-mission-control.js';
import { FileHookLog, type HookLog } from '#src/services/hook-log/hook-log.js';

const healthSchema = z.looseObject({
  status: z.string(),
  checks: z.record(z.string(), z.unknown()),
});

const cachedApiBaseResolverPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  probeTimeoutMs: z.int().positive().default(3_000),
  reprobeAfterMs: z
    .int()
    .positive()
    .default(60_000)
    .describe(
      'The least time between two probes by one process, so a down host is not asked on every failed request.',
    ),
});

export type CachedApiBaseResolverProps = z.input<
  typeof cachedApiBaseResolverPropsSchema
>;

/**
 * Finds where Mission Control is when the configured `apiUrl` is its old production origin.
 * Anything else is returned as configured and never probed. Probing sends a bare GET with no
 * credentials, so the API key can't reach the new host this way.
 */
export interface ApiBaseResolver {
  /** The address a previous switch chose for this `apiUrl`, or `apiUrl`. Makes no request. */
  cachedOnly(apiUrl: string): string;
  /** `cachedOnly`, then a probe of the new address when `apiUrl` is the old origin. A switch is cached and logged once. */
  resolve(apiUrl: string): Promise<string>;
  /** `config`, sending to the new address when Mission Control has moved from the one it sends to now. */
  resolveConfig(config: RelayConfig): Promise<RelayConfig>;
}

/** An `ApiBaseResolver` that caches in the state directory and tells the person once, in `hooks.log`, to update `apiUrl`. */
export class CachedApiBaseResolver implements ApiBaseResolver {
  private readonly cache: ApiBaseCache;
  private readonly log: HookLog;
  private readonly probeTimeoutMs: number;
  private readonly reprobeAfterMs: number;
  private switched: { configured: string; resolved: string } | undefined;
  private lastProbeAt: number | undefined;

  constructor(props: CachedApiBaseResolverProps) {
    const valid = cachedApiBaseResolverPropsSchema.parse(props);

    this.cache = new FileApiBaseCache({
      cachePath: valid.config.apiBaseCachePath,
    });
    this.log = new FileHookLog({ logPath: valid.config.logPath });
    this.probeTimeoutMs = valid.probeTimeoutMs;
    this.reprobeAfterMs = valid.reprobeAfterMs;
  }

  cachedOnly(apiUrl: string): string {
    if (!MovedMissionControl.isLegacy(apiUrl)) {
      return apiUrl;
    }
    if (this.switched?.configured === apiUrl) {
      return this.switched.resolved;
    }
    return this.cache.read(apiUrl) ?? apiUrl;
  }

  async resolve(apiUrl: string): Promise<string> {
    const known = this.cachedOnly(apiUrl);
    if (known !== apiUrl || !MovedMissionControl.isLegacy(apiUrl)) {
      return known;
    }
    if (this.probedRecently()) {
      return apiUrl;
    }

    this.lastProbeAt = Date.now();
    if (!(await this.moved())) {
      return apiUrl;
    }

    this.switched = {
      configured: apiUrl,
      resolved: MovedMissionControl.CURRENT_BASE,
    };
    await this.remember(apiUrl);
    return MovedMissionControl.CURRENT_BASE;
  }

  async resolveConfig(config: RelayConfig): Promise<RelayConfig> {
    if (!MovedMissionControl.isLegacy(config.apiBase)) {
      return config;
    }

    const resolved = await this.resolve(config.apiUrl);
    return resolved === config.apiUrl
      ? config
      : config.withResolvedApiUrl(resolved);
  }

  private probedRecently(): boolean {
    return (
      this.lastProbeAt !== undefined &&
      Date.now() - this.lastProbeAt < this.reprobeAfterMs
    );
  }

  /** `true` only when the new address answers 200 with Mission Control's health JSON. */
  private async moved(): Promise<boolean> {
    try {
      const response = await fetch(MovedMissionControl.PROBE_URL, {
        method: 'GET',
        headers: { accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(this.probeTimeoutMs),
      });
      if (!response.ok) {
        await response.body?.cancel();
        return false;
      }
      return healthSchema.safeParse(await response.json()).success;
    } catch {
      return false;
    }
  }

  private async remember(configured: string): Promise<void> {
    const now = new Date();

    try {
      const created = await this.cache.write({
        configured,
        resolved: MovedMissionControl.CURRENT_BASE,
        at: now.toISOString(),
      });
      if (!created) {
        return;
      }
    } catch (cause) {
      this.log.failure({ event: 'api-base', cause, now });
    }
    this.log.notice({
      event: 'api-base',
      message: `Mission Control moved to ${MovedMissionControl.CURRENT_BASE}; set apiUrl in hooks.json to that address`,
      now,
    });
  }
}
