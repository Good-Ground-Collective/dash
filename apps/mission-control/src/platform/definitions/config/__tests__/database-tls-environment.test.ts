import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  AppConfig,
  developmentAuthSecret,
} from '#src/platform/definitions/config/app-config.ts';
import { ConfigError } from '#src/platform/errors.ts';

const env = {
  NODE_ENV: 'development',
  BETTER_AUTH_SECRET: developmentAuthSecret,
  BETTER_AUTH_URL: 'http://localhost:3000',
  DATABASE_URL:
    'postgres://dash:secret@192.0.2.1:54329/mission_control?host=other.test&sslmode=disable&application_name=dash',
};

describe('AppConfig database identity', () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'dash-db-tls-'));
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('preserves the original URL without a trust directory', () => {
    expect(new AppConfig(env).databaseUrl).toBe(env.DATABASE_URL);
  });

  it('identifies missing trust files, invalid hostnames and relative paths as configuration errors', async () => {
    const read = () => new AppConfig({ ...env, DATABASE_TLS_DIR: directory });
    expect(read).toThrow(ConfigError);
    expect(read).toThrow(/DATABASE_TLS_DIR/u);

    await writeFile(join(directory, 'hostname'), 'invalid/hostname');
    await writeFile(join(directory, 'server.pem'), 'fixture');
    expect(read).toThrow(/DATABASE_TLS_DIR/u);
    expect(
      () => new AppConfig({ ...env, DATABASE_TLS_DIR: 'relative' }),
    ).toThrow(/DATABASE_TLS_DIR/u);
  });

  it('uses the pinned DNS name and certificate in the connection URL', async () => {
    await writeFile(join(directory, 'hostname'), 'db.example.test\n');
    await writeFile(join(directory, 'server.pem'), 'fixture');

    const url = new URL(
      new AppConfig({ ...env, DATABASE_TLS_DIR: directory }).databaseUrl,
    );

    expect(url.hostname).toBe('db.example.test');
    expect(url.searchParams.has('host')).toBe(false);
    expect(url.searchParams.get('sslmode')).toBe('verify-full');
    expect(url.searchParams.get('sslrootcert')).toBe(
      join(directory, 'server.pem'),
    );
    expect(url.searchParams.get('application_name')).toBe('dash');
    expect(url.username).toBe('dash');
    expect(url.port).toBe('54329');
    expect(url.pathname).toBe('/mission_control');
  });
});
