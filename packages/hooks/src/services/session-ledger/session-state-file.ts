import { rename, writeFile } from 'node:fs/promises';

import type { SessionState } from '#src/services/session-ledger/session-state.js';

export class SessionStateFile {
  /** Writes to a temporary file and renames it, so a reader never sees half a counter file. */
  static async save(statePath: string, state: SessionState): Promise<void> {
    const temporary = `${statePath}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify(state));
    await rename(temporary, statePath);
  }
}
