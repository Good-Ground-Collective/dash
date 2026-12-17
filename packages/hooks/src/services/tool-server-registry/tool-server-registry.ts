import {
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { uptime } from 'node:os';
import path from 'node:path';

import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import { RelayLock } from '#src/services/relay-lock/relay-lock.js';
import {
  type ToolServerRecord,
  toolServerRecordSchema,
} from '#src/services/tool-server-registry/tool-server-record.js';

const fileToolServerRegistryPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
});

export type FileToolServerRegistryProps = z.input<
  typeof fileToolServerRegistryPropsSchema
>;

const recordFileSchema = jsonLineSchema.pipe(toolServerRecordSchema);

/** Which Claude Code sessions have a Dash tool server running, so a hook can tell whether sending an agent there will work. */
export interface ToolServerRegistry {
  /** Whether the Dash tool server of the Claude Code process `claudePid` is running. `false` when its record is missing, damaged, for another process or from before this boot, and when the server process has exited. A server killed outright can still read as running if the operating system gives its process ID to another process within the same boot, so a caller must tolerate that. */
  isRunning(claudePid: number | undefined): boolean;
  /** Records that the calling process is the tool server of the Claude Code process `claudePid`, replacing an earlier server's record. */
  register(claudePid: number): void;
  /** Removes the record of `claudePid` if it names the calling process, so a server that was replaced leaves its successor's record alone. A newer server's record written between the check and the removal can be lost, after which `isRunning` says no while that server runs. */
  unregister(claudePid: number): void;
}

/** `ToolServerRegistry` kept as one owner-only JSON file per Claude Code process in the hooks' `tool-servers/` directory. */
export class FileToolServerRegistry implements ToolServerRegistry {
  private readonly directory: string;

  constructor(props: FileToolServerRegistryProps) {
    const { config } = fileToolServerRegistryPropsSchema.parse(props);

    this.directory = config.toolServersDirectory;
  }

  isRunning(claudePid: number | undefined): boolean {
    if (claudePid === undefined) {
      return false;
    }

    const record = this.read(claudePid);

    return (
      record !== undefined &&
      !FileToolServerRegistry.beforeThisBoot(this.modifiedAt(claudePid)) &&
      !FileToolServerRegistry.beforeThisBoot(Date.parse(record.startedAt)) &&
      RelayLock.isAlive(record.serverPid)
    );
  }

  /** Writes to a dot-prefixed temporary file and renames it, so a reader never sees half a record. */
  register(claudePid: number): void {
    const temporary = path.join(
      this.directory,
      `.${claudePid}.${process.pid}.tmp`,
    );
    const record: ToolServerRecord = {
      claudePid,
      serverPid: process.pid,
      startedAt: new Date(Date.now() - process.uptime() * 1000).toISOString(),
    };

    mkdirSync(this.directory, { recursive: true });
    try {
      writeFileSync(temporary, JSON.stringify(record), { mode: 0o600 });
      renameSync(temporary, this.recordPath(claudePid));
    } catch (cause) {
      rmSync(temporary, { force: true });
      throw cause;
    }
  }

  unregister(claudePid: number): void {
    if (this.read(claudePid)?.serverPid === process.pid) {
      rmSync(this.recordPath(claudePid), { force: true });
    }
  }

  /** The record in the file for `claudePid`, `undefined` when there is none, it is damaged, or it names another Claude Code process. */
  private read(claudePid: number): ToolServerRecord | undefined {
    try {
      const parsed = recordFileSchema.safeParse(
        readFileSync(this.recordPath(claudePid), 'utf8').trim(),
      );

      return parsed.success && parsed.data.claudePid === claudePid
        ? parsed.data
        : undefined;
    } catch {
      return undefined;
    }
  }

  private modifiedAt(claudePid: number): number {
    try {
      return statSync(this.recordPath(claudePid)).mtimeMs;
    } catch {
      return 0;
    }
  }

  private recordPath(claudePid: number): string {
    return path.join(this.directory, `${claudePid}.json`);
  }

  private static beforeThisBoot(epochMs: number): boolean {
    return epochMs < Date.now() - uptime() * 1000;
  }
}
