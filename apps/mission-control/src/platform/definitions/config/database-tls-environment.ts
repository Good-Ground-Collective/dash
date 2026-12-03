import { accessSync, constants, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

export class DatabaseTlsEnvironment {
  static readonly DIRECTORY_SCHEMA = z
    .string()
    .startsWith('/')
    .transform((directory, context) => {
      try {
        const hostname = z
          .hostname()
          .parse(readFileSync(join(directory, 'hostname'), 'utf8').trim());
        const certificate = join(directory, 'server.pem');
        accessSync(certificate, constants.R_OK);
        return { hostname, certificate };
      } catch {
        context.addIssue({
          code: 'custom',
          message: 'Expected a DNS name in hostname and a readable server.pem',
        });
        return z.NEVER;
      }
    })
    .optional()
    .describe(
      'Read hostname and server.pem from the mounted directory. When unset, use DATABASE_URL as supplied.',
    );

  static connectionUrl(
    connectionString: string,
    trust: z.output<typeof DatabaseTlsEnvironment.DIRECTORY_SCHEMA>,
  ): string {
    if (trust === undefined) return connectionString;
    const url = new URL(connectionString);
    url.hostname = trust.hostname;
    url.searchParams.delete('host');
    url.searchParams.set('sslmode', 'verify-full');
    url.searchParams.set('sslrootcert', trust.certificate);
    return url.toString();
  }
}
