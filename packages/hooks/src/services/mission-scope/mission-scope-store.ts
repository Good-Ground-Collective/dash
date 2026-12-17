import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import { FileSessionLedger } from '#src/services/session-ledger/session-ledger.js';
import {
  type MissionScopeRecord,
  missionScopeRecordSchema,
} from '#src/services/mission-scope/mission-scope-record.js';

const fileMissionScopeStorePropsSchema = z.object({
  config: z.instanceof(HooksConfig),
});

export type FileMissionScopeStoreProps = z.input<
  typeof fileMissionScopeStorePropsSchema
>;

const missionScopeFileSchema = jsonLineSchema.pipe(missionScopeRecordSchema);

/** Remembers which mission, if any, each session is running, so the forwarders know what to report. */
export interface MissionScopeStore {
  /** Replaces the session's record, so a second mission started in the same session supersedes the first. */
  record(scope: MissionScopeRecord): Promise<void>;
  clear(sessionId: string): Promise<void>;
  /** The session's record, or nothing when it has none or the file is damaged. */
  find(sessionId: string): Promise<MissionScopeRecord | undefined>;
  /** Every readable record; a damaged file is skipped. */
  list(): Promise<MissionScopeRecord[]>;
}

/** A `MissionScopeStore` keeping one owner-only JSON file per session under the hooks' `missions/` directory. */
export class FileMissionScopeStore implements MissionScopeStore {
  private readonly directory: string;

  constructor(props: FileMissionScopeStoreProps) {
    const { config } = fileMissionScopeStorePropsSchema.parse(props);

    this.directory = config.missionsDirectory;
  }

  /** Writes to a dot-prefixed temporary file and renames it, so a reader never sees half a record. */
  async record(scope: MissionScopeRecord): Promise<void> {
    const target = this.recordPath(scope.sessionId);
    const temporary = path.join(
      this.directory,
      `.${path.basename(target)}.${process.pid}.tmp`,
    );

    await mkdir(this.directory, { recursive: true });
    await writeFile(temporary, JSON.stringify(scope), { mode: 0o600 });
    await rename(temporary, target);
  }

  async clear(sessionId: string): Promise<void> {
    await rm(this.recordPath(sessionId), { force: true });
  }

  async find(sessionId: string): Promise<MissionScopeRecord | undefined> {
    const scope = await this.read(this.recordPath(sessionId));

    return scope?.sessionId === sessionId ? scope : undefined;
  }

  async list(): Promise<MissionScopeRecord[]> {
    const names = await readdir(this.directory).catch(() => []);
    const records = await Promise.all(
      names
        .filter((name) => name.endsWith('.json') && !name.startsWith('.'))
        .map((name) => this.read(path.join(this.directory, name))),
    );

    return records.filter((scope) => scope !== undefined);
  }

  private async read(file: string): Promise<MissionScopeRecord | undefined> {
    const text = await readFile(file, 'utf8').catch(() => undefined);
    const parsed = missionScopeFileSchema.safeParse(text);

    return parsed.success ? parsed.data : undefined;
  }

  private recordPath(sessionId: string): string {
    return path.join(
      this.directory,
      `${FileSessionLedger.fileStem(sessionId)}.json`,
    );
  }
}
