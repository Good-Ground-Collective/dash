import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HooksConfig } from '#src/config/hooks-config.js';
import { RelayConfig } from '#src/config/relay-config.js';
import { MissionControlUnavailableError } from '#src/errors.js';
import { CachedApiBaseResolver } from '#src/services/api-base-resolver/api-base-resolver.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';

const legacy = 'https://api.dash.doublel.studio';
const current = 'https://dash.doublel.studio/mc';

let directory: string;
let mailbox: MissionControlMailbox;
let cutover: boolean;
let requested: string[];

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'dash-hooks-mailbox-'));
  cutover = false;
  requested = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      requested.push(url);
      if (url === `${current}/healthz`) {
        return Promise.resolve(
          cutover
            ? Response.json({ status: 'ok', checks: {} })
            : new Response('<html>404</html>', { status: 404 }),
        );
      }
      if (url.startsWith(legacy)) {
        return Promise.reject(new TypeError('fetch failed'));
      }
      return Promise.resolve(Response.json({ results: [], answers: [] }));
    }),
  );
  mailbox = new MissionControlMailbox({
    config: new RelayConfig({
      apiUrl: legacy,
      apiKey: 'dash_dev_secret-key-value',
      reporterName: 'seth-laptop',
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
  vi.useRealTimers();
  await rm(directory, { recursive: true, force: true });
});

describe('MissionControlMailbox when Mission Control moves', () => {
  it('fails the request that cannot connect, then sends to the new address once the probe succeeds', async () => {
    cutover = true;

    await expect(mailbox.send([])).rejects.toBeInstanceOf(
      MissionControlUnavailableError,
    );
    await mailbox.send([]);
    await mailbox.fetchAnswers();

    expect(requested).toEqual([
      `${legacy}/api/agents/seth-laptop/mailbox`,
      `${current}/healthz`,
      `${current}/api/agents/seth-laptop/mailbox`,
      `${current}/api/agents/seth-laptop/mailbox/answers`,
    ]);
  });

  it('probes after a failure no more than once a minute while the old address keeps failing', async () => {
    vi.useFakeTimers();

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await expect(mailbox.send([])).rejects.toBeInstanceOf(
        MissionControlUnavailableError,
      );
    }
    expect(requested.filter((url) => url.endsWith('/healthz'))).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(60_000);
    cutover = true;
    await expect(mailbox.send([])).rejects.toBeInstanceOf(
      MissionControlUnavailableError,
    );
    await mailbox.send([]);

    expect(requested.at(-1)).toBe(`${current}/api/agents/seth-laptop/mailbox`);
  });
});
