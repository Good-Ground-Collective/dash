import { mkdir, writeFile } from 'node:fs/promises';

/** Writes into a session's folder under `permission-asks`. */
export class PendingFolder {
  static readonly WRITE_ATTEMPTS = 3;

  /** Writes a file into the folder, making the folder first. A sweep can remove the folder, empty, between the two, so it tries again. */
  static async write(props: {
    directory: string;
    file: string;
    content: string;
  }): Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await mkdir(props.directory, { recursive: true, mode: 0o700 });
        await writeFile(props.file, props.content, { mode: 0o600 });
        return;
      } catch (cause) {
        if (attempt >= PendingFolder.WRITE_ATTEMPTS) {
          throw cause;
        }
      }
    }
  }
}
