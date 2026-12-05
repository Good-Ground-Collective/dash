import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { inspect } from 'node:util';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TeeConfig } from '#src/config/tee-config.js';
import { RelayConfigExposedError, TeeConfigInvalidError } from '#src/errors.js';

const relaySettings = {
  apiUrl: 'https://dash.example.com',
  apiKey: 'dash_dev_secret-key-value',
  reporterName: 'seth-laptop',
};
const headerSecret = 'Bearer collector-secret-value';

let configHome: string;

beforeEach(() => {
  configHome = mkdtempSync(path.join(tmpdir(), 'dash-tee-config-'));
});

afterEach(() => {
  rmSync(configHome, { recursive: true, force: true });
});

interface HooksFile {
  apiUrl?: string;
  apiKey?: string;
  reporterName?: string;
  tee?: {
    port?: number;
    upstreams?: { url: string; headers?: Record<string, string> }[];
  };
}

/** Writes `dash/hooks.json` under the test's config home. */
class ConfigFile {
  static write(contents: HooksFile, mode = 0o600): void {
    mkdirSync(path.join(configHome, 'dash'));
    writeFileSync(
      path.join(configHome, 'dash', 'hooks.json'),
      JSON.stringify(contents),
      { mode },
    );
  }
}

describe('TeeConfig.load', () => {
  it('reads the tee section beside the relay settings', async () => {
    ConfigFile.write({
      ...relaySettings,
      tee: {
        port: 4400,
        upstreams: [
          {
            url: 'https://otel.example.com/v1/metrics',
            headers: { Authorization: headerSecret },
          },
        ],
      },
    });

    const config = await TeeConfig.load({ XDG_CONFIG_HOME: configHome });

    expect(config?.port).toBe(4400);
    expect(config?.dashMetricsUrl).toBe(
      'https://dash.example.com/api/agents/otlp/v1/metrics',
    );
    expect(config?.upstreams).toEqual([
      {
        url: 'https://otel.example.com/v1/metrics',
        headers: { Authorization: headerSecret },
      },
    ]);
  });
});

describe('TeeConfig after Mission Control moves', () => {
  it('builds the OTLP metrics URL from the resolved base once Mission Control has moved', async () => {
    ConfigFile.write({
      ...relaySettings,
      apiUrl: 'https://api.dash.doublel.studio',
      tee: { port: 4400 },
    });

    const config = await TeeConfig.load({ XDG_CONFIG_HOME: configHome });
    const moved = config?.withRelayConfig(
      config.relayConfig.withResolvedApiUrl('https://dash.doublel.studio/mc'),
    );

    expect(config?.dashMetricsUrl).toBe(
      'https://api.dash.doublel.studio/api/agents/otlp/v1/metrics',
    );
    expect(moved?.dashMetricsUrl).toBe(
      'https://dash.doublel.studio/mc/api/agents/otlp/v1/metrics',
    );
    expect(moved?.port).toBe(4400);
  });

  it('defaults to the OTLP/HTTP port and no extra upstreams for an empty tee section', async () => {
    ConfigFile.write({ ...relaySettings, tee: {} });

    const config = await TeeConfig.load({ XDG_CONFIG_HOME: configHome });

    expect(config?.port).toBe(4318);
    expect(config?.upstreams).toEqual([]);
  });

  it('configures no tee without a tee section, or without relay settings', async () => {
    ConfigFile.write(relaySettings);
    expect(
      await TeeConfig.load({ XDG_CONFIG_HOME: configHome }),
    ).toBeUndefined();

    rmSync(path.join(configHome, 'dash'), { recursive: true });
    ConfigFile.write({ tee: {} });
    expect(
      await TeeConfig.load({ XDG_CONFIG_HOME: configHome }),
    ).toBeUndefined();
  });
});

describe('TeeConfig.load refusals', () => {
  it('names an invalid field and never a header value', async () => {
    ConfigFile.write({
      ...relaySettings,
      tee: {
        upstreams: [
          { url: 'not a url', headers: { Authorization: headerSecret } },
          { url: 'https://otel.example.com', headers: { Host: 'x' } },
        ],
      },
    });

    const failure = await TeeConfig.load({ XDG_CONFIG_HOME: configHome }).catch(
      (cause: unknown) => cause,
    );

    expect(failure).toBeInstanceOf(TeeConfigInvalidError);
    expect(String(failure)).toContain('upstreams.0.url');
    expect(String(failure)).not.toContain(headerSecret);
  });

  it('refuses a file other users can read, since it holds upstream headers', async () => {
    ConfigFile.write({ ...relaySettings, tee: {} }, 0o644);

    await expect(
      TeeConfig.load({ XDG_CONFIG_HOME: configHome }),
    ).rejects.toBeInstanceOf(RelayConfigExposedError);
  });

  it('keeps headers and the Dash key out of JSON and inspect output', async () => {
    ConfigFile.write({
      ...relaySettings,
      tee: {
        upstreams: [
          {
            url: 'https://otel.example.com/v1/metrics',
            headers: { Authorization: headerSecret },
          },
        ],
      },
    });

    const config = await TeeConfig.load({ XDG_CONFIG_HOME: configHome });

    for (const shown of [JSON.stringify(config), inspect(config)]) {
      expect(shown).not.toContain(headerSecret);
      expect(shown).not.toContain(relaySettings.apiKey);
      expect(shown).toContain('otel.example.com');
    }
  });
});
