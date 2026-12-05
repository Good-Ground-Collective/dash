import { z } from 'zod';

import { TeeConfig } from '#src/config/tee-config.js';
import { MetricsUpstreamUnavailableError } from '#src/errors.js';
import type { ApiBaseResolver } from '#src/services/api-base-resolver/api-base-resolver.js';
import type { MetricsExport } from '#src/services/metrics-export/metrics-export.js';
import {
  HttpMetricsUpstream,
  type MetricsUpstream,
} from '#src/services/metrics-upstream/metrics-upstream.js';

const recoveringDashUpstreamPropsSchema = z.object({
  teeConfig: z.instanceof(TeeConfig),
  resolver: z.custom<ApiBaseResolver>(),
});

export type RecoveringDashUpstreamProps = z.input<
  typeof recoveringDashUpstreamPropsSchema
>;

/**
 * Dash as the tee's upstream, following Mission Control if it moves while the tee runs. When Dash
 * can't take an export it asks the resolver where Mission Control is, and later exports go to the
 * new address. The failed export is still reported as failed, so it stays buffered and is retried.
 * The tee follows the move itself rather than exiting for the next hook to restart it, so it keeps
 * its port and its open connections while it does.
 */
export class RecoveringDashUpstream implements MetricsUpstream {
  private teeConfig: TeeConfig;
  private current: HttpMetricsUpstream;
  private readonly resolver: ApiBaseResolver;

  constructor(props: RecoveringDashUpstreamProps) {
    const valid = recoveringDashUpstreamPropsSchema.parse(props);

    this.teeConfig = valid.teeConfig;
    this.resolver = valid.resolver;
    this.current = RecoveringDashUpstream.upstreamFor(valid.teeConfig);
  }

  get host(): string {
    return this.current.host;
  }

  async send(metricsExport: MetricsExport): Promise<void> {
    try {
      await this.current.send(metricsExport);
    } catch (cause) {
      if (cause instanceof MetricsUpstreamUnavailableError) {
        await this.follow();
      }
      throw cause;
    }
  }

  private async follow(): Promise<void> {
    const relayConfig = await this.resolver.resolveConfig(
      this.teeConfig.relayConfig,
    );

    if (relayConfig !== this.teeConfig.relayConfig) {
      this.teeConfig = this.teeConfig.withRelayConfig(relayConfig);
      this.current = RecoveringDashUpstream.upstreamFor(this.teeConfig);
    }
  }

  private static upstreamFor(teeConfig: TeeConfig): HttpMetricsUpstream {
    return new HttpMetricsUpstream({
      url: teeConfig.dashMetricsUrl,
      headers: { authorization: `Bearer ${teeConfig.relayConfig.apiKey}` },
    });
  }
}
