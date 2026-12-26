import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../../../../', import.meta.url));
const registration =
  /\b(?:app|scope|fastify|server)\s*\.(get|post|put|patch|delete|route|all)(?:<[^()]*>)?\(\s*('[^']*'|[^,\n)]*)/g;

/** What the source registers on Fastify, read from the text so that a route behind a setting the suite leaves unset still shows. */
export class SourceRoutes {
  /** Every route registered with its path written out, as `METHOD /path`. */
  static written(): string[] {
    return SourceRoutes.calls()
      .filter(({ path }) => path.startsWith("'"))
      .map(({ method, path }) => `${method} ${path.slice(1, -1)}`);
  }

  /** How many registrations each file makes with a path built some other way. */
  static built() {
    const files = SourceRoutes.calls()
      .filter(({ path }) => !path.startsWith("'"))
      .map(({ file }) => file);
    return Object.fromEntries(
      [...new Set(files)].map((file) => [
        file,
        files.filter((other) => other === file).length,
      ]),
    );
  }

  private static calls(): { file: string; method: string; path: string }[] {
    return readdirSync(source, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.ts') && !name.includes('__tests__'))
      .flatMap((name) => {
        const file = join(source, name);
        return [...readFileSync(file, 'utf8').matchAll(registration)].map(
          ([, method = '', path = '']) => ({
            file: relative(source, file),
            method: method.toUpperCase(),
            path,
          }),
        );
      });
  }
}
