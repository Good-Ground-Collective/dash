import { accessSync, constants, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

export class DatabaseTlsEnvironment {
  static readonly DIRECTORY_SCHEMA = z
    .string()
    .startsWith('/')
    .transform((directory, context) => {
      const hostnameFile = join(directory, 'hostname');
      const certificate = join(directory, 'server.pem');
      let file = hostnameFile;
      try {
        const hostname = readFileSync(hostnameFile, 'utf8').trim();
        if (!z.hostname().safeParse(hostname).success) {
          context.addIssue({
            code: 'custom',
            message: `${hostnameFile} does not contain a valid DNS name`,
          });
          return z.NEVER;
        }

        file = certificate;
        accessSync(certificate, constants.R_OK);
        return { hostname, certificate };
      } catch (error) {
        const result = z
          .object({ code: z.string().regex(/^[A-Z][A-Z0-9_]*$/u) })
          .safeParse(error);
        context.addIssue({
          code: 'custom',
          message: `Cannot read ${file}: ${result.success ? result.data.code : 'unknown error'}`,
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
