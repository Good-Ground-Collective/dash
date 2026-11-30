import { z } from 'zod';

import {
  MetricsUpstreamRefusedError,
  MetricsUpstreamRejectedError,
  MetricsUpstreamUnavailableError,
} from '#src/errors.js';
import type { MetricsExport } from '#src/services/metrics-export/metrics-export.js';

const errorIdentifierSchema = z.string().regex(/^\w{1,64}$/);

const httpMetricsUpstreamPropsSchema = z.object({
  url: z.url({ protocol: /^https?$/ }),
  headers: z
    .record(z.string(), z.string())
    .default({})
    .describe('Sent with every export. Never logged or put in an error.'),
  timeoutMs: z.int().positive().default(30_000),
});

export type HttpMetricsUpstreamProps = z.input<
  typeof httpMetricsUpstreamPropsSchema
>;

/** A collector the tee forwards metrics exports to. */
export interface MetricsUpstream {
  /** Names the upstream in logs without revealing anything secret: its host. */
  readonly host: string;
  /**
   * Throws `MetricsUpstreamRefusedError` on a 401 or 403, `MetricsUpstreamRejectedError` on a 4xx
   * that retrying can't fix, and `MetricsUpstreamUnavailableError` for anything worth retrying.
   */
  send(metricsExport: MetricsExport): Promise<void>;
}

/** Posts exports to an OTLP/HTTP metrics endpoint with the configured headers. Error details come from names, codes and statuses only: `fetch` messages can quote the request, headers included. */
export class HttpMetricsUpstream implements MetricsUpstream {
  readonly host: string;
  private readonly url: string;
  private readonly headers: Record<string, string>;
  private readonly timeoutMs: number;

  constructor(props: HttpMetricsUpstreamProps) {
    const valid = httpMetricsUpstreamPropsSchema.parse(props);

    this.url = valid.url;
    this.host = new URL(valid.url).host;
    this.headers = valid.headers;
    this.timeoutMs = valid.timeoutMs;
  }

  async send(metricsExport: MetricsExport): Promise<void> {
    const response = await this.post(metricsExport);
    await response.body?.cancel();

    if (response.ok) {
      return;
    }
    if (response.status === 401 || response.status === 403) {
      throw new MetricsUpstreamRefusedError({
        host: this.host,
        status: response.status,
      });
    }
    if (
      response.status >= 400 &&
      response.status < 500 &&
      response.status !== 408 &&
      response.status !== 429
    ) {
      throw new MetricsUpstreamRejectedError({
        host: this.host,
        status: response.status,
      });
    }
    throw new MetricsUpstreamUnavailableError({
      host: this.host,
      detail: `it answered HTTP ${response.status}`,
    });
  }

  private async post(metricsExport: MetricsExport): Promise<Response> {
    try {
      return await fetch(this.url, {
        method: 'POST',
        headers: this.headersFor(metricsExport),
        body: new Uint8Array(metricsExport.body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      throw new MetricsUpstreamUnavailableError({
        host: this.host,
        detail: HttpMetricsUpstream.describe(cause),
      });
    }
  }

  private headersFor(metricsExport: MetricsExport): Headers {
    const headers = new Headers(this.headers);
    headers.set('content-type', metricsExport.contentType);
    if (metricsExport.contentEncoding !== undefined) {
      headers.set('content-encoding', metricsExport.contentEncoding);
    }
    return headers;
  }

  private static describe(cause: unknown): string {
    const name = errorIdentifierSchema.safeParse(
      cause instanceof Error ? cause.name : undefined,
    ).data;
    const code = errorIdentifierSchema.safeParse(
      cause instanceof Error &&
        cause.cause instanceof Error &&
        'code' in cause.cause
        ? cause.cause.code
        : undefined,
    ).data;
    const reason = [name, code].filter(Boolean).join(', ');
    return reason === ''
      ? 'the request failed'
      : `the request failed (${reason})`;
  }
}
