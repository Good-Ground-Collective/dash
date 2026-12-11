import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { HooksConfig } from '#src/config/hooks-config.js';

/** Writes into a session's folder under `permission-asks`. */
export class PendingFolder {
  static readonly WRITE_ATTEMPTS = 3;

  /** The folder holding every session's folder. */
  static root(config: HooksConfig): string {
    return path.join(config.stateDirectory, 'permission-asks');
  }

  /** The folder for one session's files. */
  static sessionDirectory(config: HooksConfig, sessionId: string): string {
    return path.join(PendingFolder.root(config), encodeURIComponent(sessionId));
  }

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
