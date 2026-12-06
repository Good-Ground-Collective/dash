import { mkdtempSync } from 'node:fs';
import { readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HooksConfig } from '#src/config/hooks-config.js';
import { RelayConfig } from '#src/config/relay-config.js';
import { CachedApiBaseResolver } from '#src/services/api-base-resolver/api-base-resolver.js';

const legacy = 'https://api.dash.doublel.studio';
const current = 'https://dash.doublel.studio/mc';
const probe = `${current}/healthz`;

let directory: string;
let config: HooksConfig;

class Probe {
  static healthy(): Response {
    return Response.json({ status: 'ok', checks: { database: 'ok' } });
  }

  static webAppNotFound(): Response {
    return new Response('<html><body>404 Not Found</body></html>', {
      status: 404,
      headers: { 'content-type': 'text/html' },
    });
  }

  static stub(...answers: (Response | Error)[]) {
    const fetch = vi.fn<typeof globalThis.fetch>();
    for (const answer of answers) {
      if (answer instanceof Error) {
        fetch.mockRejectedValueOnce(answer);
      } else {
        fetch.mockResolvedValueOnce(answer);
      }
    }
    vi.stubGlobal('fetch', fetch);
    return fetch;
  }

  static relayConfig(apiUrl: string): RelayConfig {
    return new RelayConfig({
      apiUrl,
      apiKey: 'dash_dev_secret-key-value',
      reporterName: 'seth-laptop',
    });
  }
}

const unusableAnswers: [string, () => Response | Error][] = [
  ['the web app 404 page', () => Probe.webAppNotFound()],
  [
    'a 200 that is not JSON',
    () => new Response('<html></html>', { status: 200 }),
  ],
  ['JSON without checks', () => Response.json({ status: 'ok' })],
  [
    'JSON whose checks is not an object',
    () => Response.json({ status: 'ok', checks: [] }),
  ],
  [
    'a 503 carrying health JSON',
    () => Response.json({ status: 'down', checks: {} }, { status: 503 }),
  ],
  ['a connection error', () => new TypeError('fetch failed')],
  [
    'a timeout',
    () => new DOMException('The operation timed out', 'TimeoutError'),
  ],
];

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'dash-hooks-base-'));
  config = new HooksConfig({
    stateDirectory: directory,
    mailboxRoot: path.join(directory, 'mailbox'),
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  await rm(directory, { recursive: true, force: true });
});

describe('CachedApiBaseResolver probing', () => {
  it.each([legacy, `${legacy}/`])(
    'switches to Mission Control under the web app when %s is configured and the health JSON answers',
    async (apiUrl) => {
      Probe.stub(Probe.healthy());

      const resolved = await new CachedApiBaseResolver({ config }).resolve(
        apiUrl,
      );

      expect(resolved).toBe(current);
    },
  );

  it('sends the probe with no credentials', async () => {
    const fetch = Probe.stub(Probe.healthy());

    await new CachedApiBaseResolver({ config }).resolve(legacy);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]?.[0]).toBe(probe);
    const headers = new Headers(fetch.mock.calls[0]?.[1]?.headers);
    expect(headers.has('authorization')).toBe(false);
    expect(headers.has('cookie')).toBe(false);
  });

  it.each(unusableAnswers)(
    'keeps the configured URL when the probe finds %s',
    async (_, answer) => {
      Probe.stub(answer());

      const resolver = new CachedApiBaseResolver({ config });

      expect(await resolver.resolve(legacy)).toBe(legacy);
      await expect(stat(config.apiBaseCachePath)).rejects.toThrow();
      expect(await readFile(config.logPath, 'utf8').catch(() => '')).toBe('');
    },
  );

  it.each([
    'https://dash.example.com',
    'https://api.dash.doublel.studio/api',
    'http://api.dash.doublel.studio',
    'https://api.dash.doublel.studio:8443',
    current,
  ])('uses %s unchanged and never probes it', async (apiUrl) => {
    const fetch = Probe.stub();

    const resolver = new CachedApiBaseResolver({ config });

    expect(await resolver.resolve(apiUrl)).toBe(apiUrl);
    expect(resolver.cachedOnly(apiUrl)).toBe(apiUrl);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('CachedApiBaseResolver probing again', () => {
  it('probes again after a failure no more than once a minute', async () => {
    vi.useFakeTimers();
    const fetch = Probe.stub(
      Probe.webAppNotFound(),
      Probe.webAppNotFound(),
      Probe.healthy(),
    );
    const resolver = new CachedApiBaseResolver({ config });

    expect(await resolver.resolve(legacy)).toBe(legacy);
    expect(await resolver.resolve(legacy)).toBe(legacy);
    expect(fetch).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(await resolver.resolve(legacy)).toBe(legacy);
    expect(fetch).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(await resolver.resolve(legacy)).toBe(current);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

describe('CachedApiBaseResolver remembering a switch', () => {
  it('caches a switch in the state directory, owner-only, for later processes', async () => {
    Probe.stub(Probe.healthy());
    await new CachedApiBaseResolver({ config }).resolve(legacy);

    const fetch = Probe.stub();
    const later = new CachedApiBaseResolver({ config });

    expect(later.cachedOnly(legacy)).toBe(current);
    expect(await later.resolve(legacy)).toBe(current);
    expect(fetch).not.toHaveBeenCalled();
    expect(path.dirname(config.apiBaseCachePath)).toBe(directory);
    expect((await stat(config.apiBaseCachePath)).mode & 0o777).toBe(0o600);
    expect(
      JSON.parse(await readFile(config.apiBaseCachePath, 'utf8')),
    ).toMatchObject({ configured: legacy, resolved: current });
  });

  it('ignores the cache once the configured apiUrl changes', async () => {
    Probe.stub(Probe.healthy());
    await new CachedApiBaseResolver({ config }).resolve(legacy);

    const fetch = Probe.stub(Probe.webAppNotFound());
    const later = new CachedApiBaseResolver({ config });

    expect(await later.resolve(`${legacy}/`)).toBe(`${legacy}/`);
    expect(await later.resolve('https://dash.example.com')).toBe(
      'https://dash.example.com',
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('writes one line to hooks.log for a switch and none when a later process reads the cache', async () => {
    Probe.stub(Probe.healthy());
    const first = new CachedApiBaseResolver({ config });
    await first.resolve(legacy);
    await first.resolve(legacy);
    await new CachedApiBaseResolver({ config }).resolve(legacy);
    await new CachedApiBaseResolver({ config }).resolveConfig(
      Probe.relayConfig(legacy),
    );

    const log = await readFile(config.logPath, 'utf8');
    const lines = log.trimEnd().split('\n');

    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(
      `Mission Control moved to ${current}; set apiUrl in hooks.json to that address`,
    );
  });

  it('never writes hooks.json', async () => {
    const hooksJson = path.join(directory, 'hooks.json');
    const bytes = JSON.stringify({ apiUrl: legacy, apiKey: 'dash_x' });
    await writeFile(hooksJson, bytes, { mode: 0o600 });
    const before = await stat(hooksJson);
    Probe.stub(Probe.healthy());

    await new CachedApiBaseResolver({ config }).resolve(legacy);

    const after = await stat(hooksJson);
    expect(await readFile(hooksJson, 'utf8')).toBe(bytes);
    expect(after.mode).toBe(before.mode);
    expect(after.mtimeMs).toBe(before.mtimeMs);
  });
});

describe('CachedApiBaseResolver racing processes', () => {
  it('writes one hooks.log line when two processes switch at the same moment', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof globalThis.fetch>(async () => Probe.healthy()),
    );

    const answers = await Promise.all([
      new CachedApiBaseResolver({ config }).resolve(legacy),
      new CachedApiBaseResolver({ config }).resolve(legacy),
    ]);

    const lines = (await readFile(config.logPath, 'utf8'))
      .trimEnd()
      .split('\n');
    expect(answers).toEqual([current, current]);
    expect(lines).toHaveLength(1);
    expect((await stat(config.apiBaseCachePath)).mode & 0o777).toBe(0o600);
  });

  it('replaces a stale cache entry and logs the new switch', async () => {
    await writeFile(config.apiBaseCachePath, 'not json', { mode: 0o600 });
    Probe.stub(Probe.healthy());

    await new CachedApiBaseResolver({ config }).resolve(legacy);

    expect(
      JSON.parse(await readFile(config.apiBaseCachePath, 'utf8')),
    ).toMatchObject({ configured: legacy, resolved: current });
    expect(
      (await readFile(config.logPath, 'utf8')).trimEnd().split('\n'),
    ).toHaveLength(1);
  });
});

describe('CachedApiBaseResolver resolving a relay configuration', () => {
  it('builds every route under the new base and keeps the configured URL for the refused-key fingerprint', async () => {
    Probe.stub(Probe.healthy());
    const original = Probe.relayConfig(`${legacy}/`);

    const resolved = await new CachedApiBaseResolver({
      config,
    }).resolveConfig(original);

    const agent = `${current}/api/agents/seth-laptop`;
    expect(resolved.apiUrl).toBe(`${legacy}/`);
    expect(resolved.batchUrl).toBe(`${agent}/heartbeats/batch`);
    expect(resolved.mailboxUrl).toBe(`${agent}/mailbox`);
    expect(resolved.answersUrl).toBe(`${agent}/mailbox/answers`);
    expect(resolved.answersAckUrl).toBe(`${agent}/mailbox/answers/ack`);
    expect(resolved.presenceUrl).toBe(`${agent}/presence`);
    expect(resolved.fingerprint).toBe(original.fingerprint);
  });
});
