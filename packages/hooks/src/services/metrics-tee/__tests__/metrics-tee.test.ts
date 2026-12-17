import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TeeHarness } from '#src/__tests__/support/tee-harness.js';
import { TeePortInUseError } from '#src/errors.js';
import { LocalMetricsTee } from '#src/services/metrics-tee/metrics-tee.js';

const upstreamSecret = 'upstream-secret-token';
const protobufBytes = Buffer.from([0x0a, 0x02, 0x0a, 0x00, 0xff, 0x00, 0x7f]);
const dashKey = TeeHarness.DASH_KEY;
const deliveryWait = { timeout: 15_000 };

let harness: TeeHarness;

beforeEach(async () => {
  harness = new TeeHarness();
  await harness.begin();
});

afterEach(async () => {
  await harness.end();
});

describe('LocalMetricsTee forwarding', () => {
  it('forwards each export to Dash and every extra upstream unchanged, each with its own headers', async () => {
    const first = await harness.collector();
    const second = await harness.collector();
    const { port } = await harness.startTee([
      {
        url: `${first.url}/v1/metrics`,
        headers: { authorization: `Bearer ${upstreamSecret}` },
      },
      { url: `${second.url}/v1/metrics`, headers: { 'x-team': 'platform' } },
    ]);

    const response = await TeeHarness.exportMetrics({
      port,
      body: protobufBytes,
    });

    expect(response.status).toBe(200);
    await vi.waitFor(() => {
      expect(harness.dash.requests).toHaveLength(1);
      expect(first.requests).toHaveLength(1);
      expect(second.requests).toHaveLength(1);
    }, deliveryWait);
    for (const collector of [harness.dash, first, second]) {
      expect(collector.requests[0]?.body.equals(protobufBytes)).toBe(true);
      expect(collector.requests[0]?.headers['content-type']).toBe(
        'application/x-protobuf',
      );
    }
    expect(harness.dash.requests[0]?.path).toBe('/api/agents/otlp/v1/metrics');
    expect(harness.dash.requests[0]?.headers.authorization).toBe(
      `Bearer ${dashKey}`,
    );
    expect(first.requests[0]?.headers.authorization).toBe(
      `Bearer ${upstreamSecret}`,
    );
    expect(first.requests[0]?.headers['x-team']).toBeUndefined();
    expect(second.requests[0]?.headers['x-team']).toBe('platform');
  });

  it('keeps delivering to the other upstreams while one is down, and still answers Claude Code', async () => {
    const downPort = await harness.deadPort();
    const up = await harness.collector();
    const { port } = await harness.startTee([
      {
        url: `http://127.0.0.1:${downPort}/v1/metrics`,
        headers: { authorization: `Bearer ${upstreamSecret}` },
      },
      { url: `${up.url}/v1/metrics` },
    ]);

    for (let count = 0; count < 3; count += 1) {
      const response = await TeeHarness.exportMetrics({
        port,
        body: protobufBytes,
      });
      expect(response.status).toBe(200);
    }

    await vi.waitFor(() => {
      expect(up.requests).toHaveLength(3);
      expect(harness.dash.requests).toHaveLength(3);
    }, deliveryWait);
  });
});

describe('LocalMetricsTee other requests', () => {
  it('forwards JSON exports and answers them with JSON', async () => {
    const { port } = await harness.startTee();

    const response = await TeeHarness.exportMetrics({
      port,
      body: Buffer.from('{"resourceMetrics":[]}'),
      contentType: 'application/json',
    });

    expect(await response.json()).toEqual({});
    await vi.waitFor(() => {
      expect(TeeHarness.bodies(harness.dash)).toEqual([
        '{"resourceMetrics":[]}',
      ]);
    }, deliveryWait);
  });

  it('answers 404 to other paths and 415 to other content types, forwarding nothing', async () => {
    const { port } = await harness.startTee();

    const traces = await TeeHarness.exportMetrics({
      port,
      body: Buffer.from('x'),
      path: '/v1/traces',
    });
    const text = await TeeHarness.exportMetrics({
      port,
      body: Buffer.from('x'),
      contentType: 'text/plain',
    });

    expect(traces.status).toBe(404);
    expect(text.status).toBe(415);
    expect(harness.dash.requests).toHaveLength(0);
  });

  it('refuses to start when the port is taken', async () => {
    const taken = await harness.collector();
    const tee = new LocalMetricsTee({
      config: harness.state.config,
      teeConfig: harness.teeConfig({ port: taken.port }),
    });

    await expect(tee.start()).rejects.toBeInstanceOf(TeePortInUseError);
  });
});

describe('LocalMetricsTee while Dash is unreachable', () => {
  it('buffers exports and delivers them in order once Dash answers again', async () => {
    harness.dash.status = 503;
    const { port } = await harness.startTee();

    await TeeHarness.exportMetrics({ port, body: Buffer.from('first') });
    await TeeHarness.exportMetrics({ port, body: Buffer.from('second') });
    await vi.waitFor(() => {
      expect(harness.dash.requests.length).toBeGreaterThan(0);
    }, deliveryWait);
    harness.dash.status = 200;

    await vi.waitFor(async () => {
      expect(TeeHarness.bodies(harness.dash).slice(-2)).toEqual([
        'first',
        'second',
      ]);
      expect(await harness.bufferedFiles()).toEqual([]);
    }, deliveryWait);
  });

  it('delivers what an earlier tee left buffered after the tee, or Mission Control, was down', async () => {
    await harness.dash.stop();
    const first = await harness.startTee();
    await TeeHarness.exportMetrics({
      port: first.port,
      body: Buffer.from('survivor'),
    });
    await first.tee.stop();

    await harness.restartDash();
    await harness.startTee();

    await vi.waitFor(() => {
      expect(TeeHarness.bodies(harness.dash)).toEqual(['survivor']);
    }, deliveryWait);
  });

  it('keeps an export Dash refused the key for, and delivers it once the key works', async () => {
    harness.dash.status = 401;
    const { port } = await harness.startTee();
    await TeeHarness.exportMetrics({ port, body: Buffer.from('kept') });
    await vi.waitFor(() => {
      expect(harness.dash.requests.length).toBeGreaterThan(1);
    }, deliveryWait);
    harness.dash.status = 200;

    await vi.waitFor(async () => {
      expect(await harness.bufferedFiles()).toEqual([]);
    }, deliveryWait);
    expect(TeeHarness.bodies(harness.dash).at(-1)).toBe('kept');
  });
});

describe('LocalMetricsTee buffer limits', () => {
  it('drops an export Dash says it will never accept, so the ones behind it still arrive', async () => {
    harness.dash.status = 400;
    const { port } = await harness.startTee();
    await TeeHarness.exportMetrics({ port, body: Buffer.from('malformed') });
    await vi.waitFor(() => {
      expect(harness.dash.requests).toHaveLength(1);
    }, deliveryWait);
    harness.dash.status = 200;

    await TeeHarness.exportMetrics({ port, body: Buffer.from('good') });

    await vi.waitFor(() => {
      expect(TeeHarness.bodies(harness.dash)).toEqual(['malformed', 'good']);
    }, deliveryWait);
  });

  it('drops the oldest buffered exports past the size limit', async () => {
    harness.dash.status = 503;
    const { port } = await harness.startTee([], { maxBufferedBytes: 400 });
    for (const label of ['a', 'b', 'c']) {
      await TeeHarness.exportMetrics({ port, body: Buffer.alloc(150, label) });
    }
    const initials = (): string[] =>
      TeeHarness.bodies(harness.dash).map((body) => body[0] ?? '');

    await vi.waitFor(() => {
      expect(initials()).toContain('b');
    }, deliveryWait);
    const afterADropped = initials().indexOf('b');
    harness.dash.status = 200;

    await vi.waitFor(() => {
      expect(initials()).toContain('c');
    }, deliveryWait);
    expect(initials().slice(afterADropped)).not.toContain('a');
  });
});

describe('LocalMetricsTee logging and idling', () => {
  it('names a failing upstream by host and never writes a header value', async () => {
    const downPort = await harness.deadPort();
    harness.dash.status = 401;
    const { port } = await harness.startTee([
      {
        url: `http://127.0.0.1:${downPort}/v1/metrics?token=${upstreamSecret}`,
        headers: { authorization: `Bearer ${upstreamSecret}` },
      },
    ]);

    await TeeHarness.exportMetrics({ port, body: protobufBytes });
    await vi.waitFor(async () => {
      const log = await harness.log();
      expect(log).toContain(`127.0.0.1:${downPort}`);
      expect(log).toContain('answered 401');
    }, deliveryWait);

    const log = await harness.log();
    expect(log).not.toContain(upstreamSecret);
    expect(log).not.toContain(dashKey);
  });

  it('is idle once nothing is exported for the idle period and nothing waits for Dash', async () => {
    const { tee, port } = await harness.startTee([], { idleExitMs: 150 });
    await TeeHarness.exportMetrics({ port, body: protobufBytes });

    await tee.idle();

    expect(harness.dash.requests).toHaveLength(1);
  });

  it('is not idle while an export still waits for Dash', async () => {
    harness.dash.status = 503;
    const { tee, port } = await harness.startTee([], { idleExitMs: 50 });
    await TeeHarness.exportMetrics({ port, body: protobufBytes });
    let idle = false;
    void tee.idle().then(() => {
      idle = true;
    });

    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(idle).toBe(false);
  });
});
