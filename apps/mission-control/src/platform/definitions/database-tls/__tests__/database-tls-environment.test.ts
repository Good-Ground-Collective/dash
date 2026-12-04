import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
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

  it('reports the missing hostname file and its error code', () => {
    const read = () => new AppConfig({ ...env, DATABASE_TLS_DIR: directory });

    expect(read).toThrow(ConfigError);
    expect(read).toThrow('DATABASE_TLS_DIR');
    expect(read).toThrow(`Cannot read ${join(directory, 'hostname')}: ENOENT`);
  });

  it('reports an invalid DNS hostname without exposing its contents', async () => {
    await writeFile(join(directory, 'hostname'), 'invalid/hostname');

    const read = () => new AppConfig({ ...env, DATABASE_TLS_DIR: directory });

    expect(read).toThrow(ConfigError);
    expect(read).toThrow('DATABASE_TLS_DIR');
    expect(read).toThrow(
      `${join(directory, 'hostname')} does not contain a valid DNS name`,
    );
    expect(read).not.toThrow('invalid/hostname');
  });

  it('reports a missing certificate after reading a valid hostname', async () => {
    await writeFile(join(directory, 'hostname'), 'db.example.test\n');

    const read = () => new AppConfig({ ...env, DATABASE_TLS_DIR: directory });

    expect(read).toThrow(ConfigError);
    expect(read).toThrow('DATABASE_TLS_DIR');
    expect(read).toThrow(
      `Cannot read ${join(directory, 'server.pem')}: ENOENT`,
    );
  });

  it('reports a hostname file that cannot be read', async () => {
    await mkdir(join(directory, 'hostname'));

    const read = () => new AppConfig({ ...env, DATABASE_TLS_DIR: directory });

    expect(read).toThrow(ConfigError);
    expect(read).toThrow('DATABASE_TLS_DIR');
    expect(read).toThrow(`Cannot read ${join(directory, 'hostname')}: EISDIR`);
  });

  it('rejects a relative trust directory', () => {
    expect(
      () => new AppConfig({ ...env, DATABASE_TLS_DIR: 'relative' }),
    ).toThrow(ConfigError);
  });
});

describe('AppConfig database connection URL', () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'dash-db-tls-'));
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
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

describe('hybrid database transport', () => {
  let directory: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'dash-db-tls-'));
    await writeFile(join(directory, 'hostname'), 'db.example.test\n');
    await writeFile(join(directory, 'server.pem'), 'fixture');
  });
  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('selects the hybrid port and direct TLS while retaining other options', async () => {
    await writeFile(join(directory, 'transport'), 'hybrid\n');
    const url = new URL(
      new AppConfig({
        ...env,
        DATABASE_URL: `${env.DATABASE_URL}&port=1234&sslnegotiation=postgres`,
        DATABASE_TLS_DIR: directory,
      }).databaseUrl,
    );
    expect(url.port).toBe('6432');
    expect(url.searchParams.has('port')).toBe(false);
    expect(url.searchParams.get('sslnegotiation')).toBe('direct');
    expect(url.searchParams.get('application_name')).toBe('dash');
    expect(url.searchParams.get('sslmode')).toBe('verify-full');
  });

  it('preserves explicit transport options when the marker is absent', () => {
    const url = new URL(
      new AppConfig({
        ...env,
        DATABASE_URL: `${env.DATABASE_URL}&port=1234&sslnegotiation=postgres`,
        DATABASE_TLS_DIR: directory,
      }).databaseUrl,
    );
    expect(url.searchParams.get('port')).toBe('1234');
    expect(url.searchParams.get('sslnegotiation')).toBe('postgres');
  });

  it('rejects a dangling transport symlink', async () => {
    await symlink(join(directory, 'missing'), join(directory, 'transport'));
    expect(
      () => new AppConfig({ ...env, DATABASE_TLS_DIR: directory }),
    ).toThrow(`Cannot read ${join(directory, 'transport')}: ENOENT`);
  });

  it('rejects an invalid marker', async () => {
    await writeFile(join(directory, 'transport'), 'typo');
    expect(
      () => new AppConfig({ ...env, DATABASE_TLS_DIR: directory }),
    ).toThrow('invalid transport');
  });
});
