import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DatabaseTlsEnvironment } from '#src/platform/definitions/config/database-tls-environment.ts';

describe('DatabaseTlsEnvironment', () => {
  it('preserves the supplied URL when there is no trust directory', () => {
    const url = 'postgres://localhost/test';
    expect(DatabaseTlsEnvironment.connectionUrl(url)).toBe(url);
  });
  it('pins the database identity for every production database client', async () => {
    const trustDirectory = await mkdtemp(join(tmpdir(), 'dash-db-tls-'));
    try {
      const databaseUrl =
        'postgres://dash:secret@192.0.2.1:54329/mission_control?host=other.test&sslmode=disable&application_name=dash';
      expect(() =>
        DatabaseTlsEnvironment.connectionUrl(databaseUrl, trustDirectory),
      ).toThrow();
      await writeFile(join(trustDirectory, 'hostname'), 'db.example.test\n');
      const url = new URL(
        DatabaseTlsEnvironment.connectionUrl(databaseUrl, trustDirectory),
      );
      expect(url.hostname).toBe('db.example.test');
      expect(url.searchParams.has('host')).toBe(false);
      expect(url.searchParams.get('sslmode')).toBe('verify-full');
      expect(url.searchParams.get('sslrootcert')).toBe(
        join(trustDirectory, 'server.pem'),
      );
      expect(url.searchParams.get('application_name')).toBe('dash');
      expect(url.username).toBe('dash');
      expect(url.port).toBe('54329');
      expect(url.pathname).toBe('/mission_control');
    } finally {
      await rm(trustDirectory, { recursive: true, force: true });
    }
  });
});
