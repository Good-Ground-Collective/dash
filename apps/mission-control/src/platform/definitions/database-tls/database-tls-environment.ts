import { accessSync, constants, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

export class DatabaseTlsEnvironment {
  static readonly DIRECTORY_SCHEMA = z
    .string()
    .startsWith('/')
    .transform((directory, context) => {
      const hostnameFile = join(directory, 'hostname');
      const certificate = join(directory, 'server.pem');
      const transportFile = join(directory, 'transport');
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
        file = transportFile;
        let transport: string | undefined;
        try {
          transport = readFileSync(transportFile, 'utf8').trim();
        } catch (error) {
          const result = z.object({ code: z.string() }).safeParse(error);
          if (!result.success || result.data.code !== 'ENOENT') throw error;
          try {
            lstatSync(transportFile);
            context.addIssue({
              code: 'custom',
              message: `Cannot read ${transportFile}: ENOENT`,
            });
            return z.NEVER;
          } catch (statError) {
            const statResult = z
              .object({ code: z.string() })
              .safeParse(statError);
            if (!statResult.success || statResult.data.code !== 'ENOENT')
              throw statError;
          }
        }
        if (transport !== undefined && transport !== 'hybrid') {
          context.addIssue({
            code: 'custom',
            message: `${transportFile} has an invalid transport`,
          });
          return z.NEVER;
        }
        return { hostname, certificate, transport };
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
    if (trust.transport === 'hybrid') {
      url.port = '6432';
      url.searchParams.delete('port');
      url.searchParams.set('sslnegotiation', 'direct');
    }
    return url.toString();
  }
}
