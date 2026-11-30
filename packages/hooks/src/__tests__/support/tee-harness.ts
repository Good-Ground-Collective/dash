import { readdir, readFile } from 'node:fs/promises';

import { FakeCollector } from '#src/__tests__/support/fake-collector.js';
import { ScratchState } from '#src/__tests__/support/scratch-state.js';
import { RelayConfig } from '#src/config/relay-config.js';
import { TeeConfig } from '#src/config/tee-config.js';
import { LocalMetricsTee } from '#src/services/metrics-tee/metrics-tee.js';

export interface UpstreamSettings {
  url: string;
  headers?: Record<string, string>;
}

/** A tee in front of a fake Dash and any extra fake collectors, all on local ports, with fast retries. */
export class TeeHarness {
  readonly state = new ScratchState();
  private readonly tees: LocalMetricsTee[] = [];
  private readonly collectors: FakeCollector[] = [];
  private fakeDash: FakeCollector | undefined;

  get dash(): FakeCollector {
    if (this.fakeDash === undefined) {
      throw new Error('begin() has not run');
    }
    return this.fakeDash;
  }

  async begin(): Promise<void> {
    this.fakeDash = await this.collector();
  }

  async collector(port = 0): Promise<FakeCollector> {
    const collector = await FakeCollector.start(port);
    this.collectors.push(collector);
    return collector;
  }

  /** Replaces Dash with a fresh fake on the same port, as when Mission Control comes back. */
  async restartDash(): Promise<void> {
    const { port } = this.dash;
    await this.dash.stop();
    this.fakeDash = await this.collector(port);
  }

  /** A port nothing listens on. */
  async deadPort(): Promise<number> {
    const collector = await FakeCollector.start();
    await collector.stop();
    return collector.port;
  }

  async startTee(
    upstreams: UpstreamSettings[] = [],
    options: { idleExitMs?: number; maxBufferedBytes?: number } = {},
  ): Promise<{ tee: LocalMetricsTee; port: number }> {
    const tee = new LocalMetricsTee({
      config: this.state.config,
      teeConfig: this.teeConfig({ ...options, upstreams, port: 0 }),
      pollMs: 10,
      minBackoffMs: 10,
      maxBackoffMs: 40,
    });
    this.tees.push(tee);
    return { tee, port: await tee.start() };
  }

  teeConfig(props: {
    port: number;
    upstreams?: UpstreamSettings[];
    idleExitMs?: number;
    maxBufferedBytes?: number;
  }): TeeConfig {
    return new TeeConfig({
      relayConfig: new RelayConfig({
        apiUrl: this.dash.url,
        apiKey: TeeHarness.DASH_KEY,
        reporterName: 'seth-laptop',
      }),
      ...props,
    });
  }

  async log(): Promise<string> {
    return readFile(this.state.config.teeLogPath, 'utf8').catch(() => '');
  }

  async bufferedFiles(): Promise<string[]> {
    return readdir(this.state.config.teeBufferDirectory).catch(() => []);
  }

  async end(): Promise<void> {
    await Promise.all(this.tees.map((tee) => tee.stop()));
    await Promise.all(this.collectors.map((collector) => collector.stop()));
    await this.state.remove();
  }

  static readonly DASH_KEY = 'dash_dev_tee-key-value';

  static async exportMetrics(props: {
    port: number;
    body: Buffer;
    contentType?: string;
    path?: string;
  }): Promise<Response> {
    return fetch(
      `http://127.0.0.1:${props.port}${props.path ?? '/v1/metrics'}`,
      {
        method: 'POST',
        headers: {
          'content-type': props.contentType ?? 'application/x-protobuf',
        },
        body: new Uint8Array(props.body),
      },
    );
  }

  static bodies(collector: FakeCollector): string[] {
    return collector.requests.map((request) => request.body.toString());
  }
}
