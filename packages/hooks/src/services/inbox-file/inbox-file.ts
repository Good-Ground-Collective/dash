import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Writes files into a session's inbox the way readers expect them: complete or absent, mode 0600. */
export class InboxFile {
  /**
   * Builds the file under a dot-name in its own folder with mode 0600, then renames it into place,
   * so a reader never sees a partial file. Writes nothing when the file already exists. Creates the folder as needed.
   */
  static async writeOnce(file: string, content: string): Promise<void> {
    if (await InboxFile.exists(file)) {
      return;
    }
    await InboxFile.replace(file, content);
  }

  /**
   * Builds the file as `writeOnce` does and renames it over whatever is there, for a file whose
   * later content supersedes the earlier, such as the verdict on an artifact version.
   */
  static async replace(file: string, content: string): Promise<void> {
    const temporary = path.join(
      path.dirname(file),
      `.${path.basename(file)}.${process.pid}.tmp`,
    );

    await mkdir(path.dirname(file), { recursive: true });
    try {
      await writeFile(temporary, content, { mode: 0o600 });
      await rename(temporary, file);
    } catch (cause) {
      await rm(temporary, { force: true });
      throw cause;
    }
  }

  /** `false` only when nothing is there (ENOENT, or ENOTDIR for a path through a non-folder); any other failure to look is thrown, never read as absent or present. */
  static async exists(target: string): Promise<boolean> {
    return stat(target).then(
      () => true,
      (cause: unknown) => {
        const code =
          cause instanceof Error && 'code' in cause ? cause.code : '';
        if (code === 'ENOENT' || code === 'ENOTDIR') {
          return false;
        }
        throw cause;
      },
    );
  }
}
