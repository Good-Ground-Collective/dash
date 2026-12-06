import { readFileSync } from 'node:fs';

/** The `XModule` classes a source file imports from a `module.ts`. */
export class ImportedModules {
  static of(file: URL): Set<string> {
    const source = readFileSync(file, 'utf8');
    const imports = source.matchAll(
      /import\s*\{([^}]*)\}\s*from\s*'#src\/[^']*\/module\.ts'/gu,
    );
    return new Set(
      [...imports].flatMap((found) =>
        (found[1] ?? '')
          .split(',')
          .map((name) => name.trim())
          .filter((name) => /^\w+Module$/u.test(name)),
      ),
    );
  }
}
