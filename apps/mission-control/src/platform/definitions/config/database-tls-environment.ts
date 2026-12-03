import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

export class DatabaseTlsEnvironment {
  /** Pins both the URL authority and the certificate used by node-postgres and DBOS. */
  static connectionUrl(
    connectionString: string,
    trustDirectory?: string,
  ): string {
    if (trustDirectory === undefined) return connectionString;
    const url = new URL(connectionString);
    url.hostname = z
      .hostname()
      .parse(readFileSync(join(trustDirectory, 'hostname'), 'utf8').trim());
    url.searchParams.delete('host');
    url.searchParams.set('sslmode', 'verify-full');
    url.searchParams.set('sslrootcert', join(trustDirectory, 'server.pem'));
    return url.toString();
  }
}
