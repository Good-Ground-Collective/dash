import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HooksConfig } from '#src/config/hooks-config.js';
import { RelayConfig } from '#src/config/relay-config.js';
import { TeeConfig } from '#src/config/tee-config.js';
import { MetricsUpstreamUnavailableError } from '#src/errors.js';
import { CachedApiBaseResolver } from '#src/services/api-base-resolver/api-base-resolver.js';
import type { MetricsExport } from '#src/services/metrics-export/metrics-export.js';
import { RecoveringDashUpstream } from '#src/services/metrics-tee/recovering-dash-upstream.js';

const legacy = 'https://api.dash.doublel.studio';
const current = 'https://dash.doublel.studio/mc';
const apiKey = 'dash_dev_secret-key-value';

let directory: string;
let upstream: RecoveringDashUpstream;
let requested: string[];

const metricsExport: MetricsExport = {
  body: Buffer.from([1, 2, 3]),
  contentType: 'application/x-protobuf',
};

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'dash-hooks-tee-'));
  requested = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      requested.push(url);
      if (url === `${current}/healthz`) {
        return Promise.resolve(Response.json({ status: 'ok', checks: {} }));
      }
      if (url.startsWith(legacy)) {
        return Promise.reject(new TypeError('fetch failed'));
      }
      return Promise.resolve(new Response(null, { status: 200 }));
    }),
  );
  upstream = new RecoveringDashUpstream({
    teeConfig: new TeeConfig({
      relayConfig: new RelayConfig({
        apiUrl: legacy,
        apiKey,
        reporterName: 'seth-laptop',
      }),
    }),
    resolver: new CachedApiBaseResolver({
      config: new HooksConfig({
        stateDirectory: directory,
        mailboxRoot: path.join(directory, 'mailbox'),
      }),
    }),
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await rm(directory, { recursive: true, force: true });
});

describe('RecoveringDashUpstream', () => {
  it('fails the export that cannot connect and sends the next one to the new address', async () => {
    await expect(upstream.send(metricsExport)).rejects.toBeInstanceOf(
      MetricsUpstreamUnavailableError,
    );
    await upstream.send(metricsExport);

    expect(requested).toEqual([
      `${legacy}/api/agents/otlp/v1/metrics`,
      `${current}/healthz`,
      `${current}/api/agents/otlp/v1/metrics`,
    ]);
    expect(upstream.host).toBe('dash.doublel.studio');
  });
});
