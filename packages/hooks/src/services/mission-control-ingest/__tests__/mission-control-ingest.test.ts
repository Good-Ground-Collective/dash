import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HooksConfig } from '#src/config/hooks-config.js';
import { RelayConfig } from '#src/config/relay-config.js';
import { MissionControlUnavailableError } from '#src/errors.js';
import { CachedApiBaseResolver } from '#src/services/api-base-resolver/api-base-resolver.js';
import { MissionControlIngest } from '#src/services/mission-control-ingest/mission-control-ingest.js';

const apiKey = 'dash_dev_secret-key-value';

const ingest = new MissionControlIngest({
  config: new RelayConfig({
    apiUrl: 'https://dash.example.com',
    apiKey,
    reporterName: 'seth-laptop',
  }),
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MissionControlIngest', () => {
  it('names a failed request by error name and code, never its message', async () => {
    const refused = Object.assign(
      new Error(`connect ECONNREFUSED Bearer ${apiKey}`),
      { code: 'ECONNREFUSED' },
    );
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValue(new TypeError('fetch failed', { cause: refused })),
    );

    const error: unknown = await ingest.send([{}]).catch((caught) => caught);

    expect(error).toBeInstanceOf(MissionControlUnavailableError);
    expect(String(error)).toContain(
      'the request failed (TypeError, ECONNREFUSED)',
    );
    expect(String(error)).not.toContain(apiKey);
  });

  it('keeps a key quoted in the error message out of the detail', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValue(
          new TypeError(
            `Headers.append: "Bearer ${apiKey}" is an invalid header value.`,
          ),
        ),
    );

    const error: unknown = await ingest.send([{}]).catch((caught) => caught);

    expect(error).toBeInstanceOf(MissionControlUnavailableError);
    expect(String(error)).not.toContain(apiKey);
  });
});

describe('MissionControlIngest when Mission Control moves', () => {
  const legacy = 'https://api.dash.doublel.studio';
  const current = 'https://dash.doublel.studio/mc';
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'dash-hooks-ingest-'));
  });

  afterEach(async () => {
    vi.useRealTimers();
    await rm(directory, { recursive: true, force: true });
  });

  it('fails the batch that cannot connect, probes, and sends the next batch to the new address', async () => {
    const requests: { url: string; authorization: string | null }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init: RequestInit) => {
        requests.push({
          url,
          authorization: new Headers(init.headers).get('authorization'),
        });
        if (url === `${current}/healthz`) {
          return Promise.resolve(Response.json({ status: 'ok', checks: {} }));
        }
        if (url.startsWith(legacy)) {
          return Promise.reject(new TypeError('fetch failed'));
        }
        return Promise.resolve(
          Response.json({ results: [{ outcome: 'created' }] }),
        );
      }),
    );
    const moving = new MissionControlIngest({
      config: new RelayConfig({
        apiUrl: legacy,
        apiKey,
        reporterName: 'seth-laptop',
      }),
      resolver: new CachedApiBaseResolver({
        config: new HooksConfig({
          stateDirectory: directory,
          mailboxRoot: path.join(directory, 'mailbox'),
        }),
      }),
    });

    await expect(moving.send([{}])).rejects.toBeInstanceOf(
      MissionControlUnavailableError,
    );
    await expect(moving.send([{}])).resolves.toEqual([{ outcome: 'created' }]);

    expect(requests.map((request) => request.url)).toEqual([
      `${legacy}/api/agents/seth-laptop/heartbeats/batch`,
      `${current}/healthz`,
      `${current}/api/agents/seth-laptop/heartbeats/batch`,
    ]);
    expect(requests.map((request) => request.authorization)).toEqual([
      `Bearer ${apiKey}`,
      null,
      `Bearer ${apiKey}`,
    ]);
  });
});
