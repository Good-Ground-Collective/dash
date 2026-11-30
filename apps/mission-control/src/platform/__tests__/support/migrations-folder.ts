import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Where Mission Control's drizzle migrations live, found from the package root so no test counts `../` segments. */
export class MigrationsFolder {
  /** The folder holding every migration. */
  static path(): string {
    return join(MigrationsFolder.packageRoot(), 'drizzle');
  }

  /** The path of one migration file, such as `0040_backfill_user_image.sql`. */
  static file(name: string): string {
    return join(MigrationsFolder.path(), name);
  }

  private static packageRoot(): string {
    let directory = dirname(fileURLToPath(import.meta.url));
    while (!existsSync(join(directory, 'package.json'))) {
      const parent = dirname(directory);
      if (parent === directory) {
        throw new TypeError('No package.json above the migrations helper');
      }
      directory = parent;
    }
    return directory;
  }
}
