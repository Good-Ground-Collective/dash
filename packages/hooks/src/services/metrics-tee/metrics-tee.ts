import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { TeeConfig } from '#src/config/tee-config.js';
import { TeePortInUseError } from '#src/errors.js';
import { CachedApiBaseResolver } from '#src/services/api-base-resolver/api-base-resolver.js';
import { FileHookLog, type HookLog } from '#src/services/hook-log/hook-log.js';
import type { MetricsExport } from '#src/services/metrics-export/metrics-export.js';
import {
  DirectoryMetricsExportBuffer,
  type MetricsExportBuffer,
} from '#src/services/metrics-export-buffer/metrics-export-buffer.js';
import {
  BufferedDashExportDelivery,
  type DashExportDelivery,
} from '#src/services/metrics-tee/dash-export-delivery.js';
import { RecoveringDashUpstream } from '#src/services/metrics-tee/recovering-dash-upstream.js';
import {
  HttpMetricsUpstream,
  type MetricsUpstream,
} from '#src/services/metrics-upstream/metrics-upstream.js';

const addressSchema = z.looseObject({ port: z.int().nonnegative() });

const maxBodyBytes = 8 * 1024 * 1024;

const localMetricsTeePropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  teeConfig: z.instanceof(TeeConfig),
  pollMs: z.int().positive().default(1_000),
  minBackoffMs: z.int().positive().default(1_000),
  maxBackoffMs: z
    .int()
    .positive()
    .default(5 * 60_000),
});

export type LocalMetricsTeeProps = z.input<typeof localMetricsTeePropsSchema>;

/** A local OTLP/HTTP metrics receiver that hands each export on to every upstream. */
export interface MetricsTee {
  /** Starts listening and returns the port. Throws `TeePortInUseError` when something else has it. */
  start(): Promise<number>;
  /** Resolves once nothing has been exported for the idle period and nothing waits for Dash. */
  idle(): Promise<void>;
  stop(): Promise<void>;
}

/**
 * Listens on `127.0.0.1` for `POST /v1/metrics`, so Claude Code can export to it as it would to a
 * collector, and forwards the bytes unchanged. An export is answered once it is safely in the
 * buffer for Dash, without waiting for any upstream. Dash gets it from the buffer, retried until
 * it is accepted; every other upstream gets it straight away, best-effort and independent of Dash
 * and of each other, so one that is down or slow costs the others nothing. Failures name the
 * upstream's host and never its headers.
 */
export class LocalMetricsTee implements MetricsTee {
  private readonly teeConfig: TeeConfig;
  private readonly log: HookLog;
  private readonly buffer: MetricsExportBuffer;
  private readonly delivery: DashExportDelivery;
  private readonly others: readonly MetricsUpstream[];
  private readonly failing = new Set<string>();
  private readonly forwards = new Set<Promise<void>>();
  private readonly server: Server;
  private lastExportAt = Date.now();
  private inFlight = 0;

  constructor(props: LocalMetricsTeeProps) {
    const valid = localMetricsTeePropsSchema.parse(props);

    this.teeConfig = valid.teeConfig;
    this.log = new FileHookLog({ logPath: valid.config.teeLogPath });
    this.buffer = new DirectoryMetricsExportBuffer({
      directory: valid.config.teeBufferDirectory,
      maxBytes: valid.teeConfig.maxBufferedBytes,
    });
    this.delivery = new BufferedDashExportDelivery({
      buffer: this.buffer,
      dash: new RecoveringDashUpstream({
        teeConfig: valid.teeConfig,
        resolver: new CachedApiBaseResolver({ config: valid.config }),
      }),
      log: this.log,
      pollMs: valid.pollMs,
      minBackoffMs: valid.minBackoffMs,
      maxBackoffMs: valid.maxBackoffMs,
    });
    this.others = valid.teeConfig.upstreams.map(
      (upstream) => new HttpMetricsUpstream(upstream),
    );
    this.server = createServer((request, response) => {
      void this.handle(request, response);
    });
  }

  async start(): Promise<number> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', (cause: NodeJS.ErrnoException) => {
        reject(
          cause.code === 'EADDRINUSE'
            ? new TeePortInUseError({ port: this.teeConfig.port })
            : cause,
        );
      });
      this.server.listen(this.teeConfig.port, '127.0.0.1', resolve);
    });

    this.lastExportAt = Date.now();
    this.delivery.start();
    return addressSchema.parse(this.server.address()).port;
  }

  async idle(): Promise<void> {
    const checkMs = Math.max(10, Math.min(1_000, this.teeConfig.idleExitMs));

    for (;;) {
      await sleep(checkMs);
      const quiet =
        this.inFlight === 0 &&
        Date.now() - this.lastExportAt >= this.teeConfig.idleExitMs;
      if (quiet && (await this.buffer.isEmpty())) {
        return;
      }
    }
  }

  async stop(): Promise<void> {
    this.server.close();
    this.server.closeAllConnections();
    await this.delivery.stop();
    await Promise.all(this.forwards);
  }

  private async handle(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    this.inFlight += 1;
    this.lastExportAt = Date.now();
    try {
      await this.respond(request, response);
    } catch (cause) {
      this.log.failure({ event: 'tee', cause, now: new Date() });
      if (!response.headersSent) {
        response.writeHead(500).end();
      }
    } finally {
      this.inFlight -= 1;
      this.lastExportAt = Date.now();
    }
  }

  private async respond(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== '/v1/metrics') {
      response.writeHead(404).end();
      return;
    }
    if (request.method !== 'POST') {
      response.writeHead(405, { allow: 'POST' }).end();
      return;
    }

    const contentType = request.headers['content-type']?.split(';')[0]?.trim();
    if (
      contentType !== 'application/json' &&
      contentType !== 'application/x-protobuf'
    ) {
      response.writeHead(415).end();
      return;
    }

    const body = await LocalMetricsTee.readBody(request);
    if (body === undefined) {
      response.writeHead(413, { connection: 'close' }).end();
      return;
    }

    const metricsExport: MetricsExport = {
      body,
      contentType,
      contentEncoding: request.headers['content-encoding'],
    };
    this.forwardToOthers(metricsExport);
    await this.buffer.add(metricsExport).then((dropped) => {
      if (dropped > 0) {
        this.log.failure({
          event: 'tee',
          cause: new Error(
            `Dropped ${dropped} buffered metrics export(s) over the size limit while Dash was unreachable`,
          ),
          now: new Date(),
        });
      }
    });
    this.delivery.wake();

    if (contentType === 'application/json') {
      response.writeHead(200, { 'content-type': 'application/json' }).end('{}');
    } else {
      response
        .writeHead(200, { 'content-type': 'application/x-protobuf' })
        .end();
    }
  }

  private forwardToOthers(metricsExport: MetricsExport): void {
    for (const upstream of this.others) {
      const forward = upstream
        .send(metricsExport)
        .then(() => {
          this.failing.delete(upstream.host);
        })
        .catch((cause: unknown) => {
          if (!this.failing.has(upstream.host)) {
            this.failing.add(upstream.host);
            this.log.failure({ event: 'tee', cause, now: new Date() });
          }
        })
        .finally(() => {
          this.forwards.delete(forward);
        });
      this.forwards.add(forward);
    }
  }

  /** The request's bytes, `undefined` once they pass the limit. */
  private static async readBody(
    request: IncomingMessage,
  ): Promise<Buffer | undefined> {
    const chunks: Buffer[] = [];
    let received = 0;

    for await (const chunk of request) {
      const bytes = z.instanceof(Buffer).parse(chunk);
      received += bytes.length;
      if (received > maxBodyBytes) {
        request.resume();
        return undefined;
      }
      chunks.push(bytes);
    }
    return Buffer.concat(chunks);
  }
}
