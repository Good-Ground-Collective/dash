import { readdir, readFile, rm, rmdir, stat } from 'node:fs/promises';
import path from 'node:path';

import { PendingFileNames } from '#src/services/permission-router/pending/pending-file-names.js';
import { pendingCreditRecordSchema } from '#src/services/permission-router/pending/pending-credit-record.js';
import { pendingPermissionRecordSchema } from '#src/services/permission-router/pending/pending-permission-record.js';
import type { FolderScan } from '#src/services/permission-router/pending/folder-scan.js';
import type { WaitingCredit } from '#src/services/permission-router/pending/waiting-credit.js';
import type { WaitingPermission } from '#src/services/permission-router/pending/waiting-permission.js';

/**
 * Reads, and clears out, the folders under `permission-asks`. A file is stale when it is old, or
 * is an ask whose record is unreadable or whose hook process has gone. Nothing here throws: a
 * cleanup that fails leaves the files for the next one.
 */
export class PermissionAskSweep {
  /** The most other sessions' folders one `register` looks at, so starting an ask stays cheap. */
  static readonly OTHER_SESSIONS_LIMIT = 50;

  /** Reads the folder without changing it. */
  static async scan(directory: string, known?: string[]): Promise<FolderScan> {
    const names = known ?? (await readdir(directory).catch(() => []));
    const scan: FolderScan = { asks: [], credits: [], tokens: [], stale: [] };

    for (const name of names) {
      const file = path.join(directory, name);
      const isToken = name.endsWith(PendingFileNames.ALLOWED_SUFFIX);
      const isAsk = name.endsWith(PendingFileNames.ASK_SUFFIX);
      const isCredit = name.endsWith(PendingFileNames.CREDIT_SUFFIX);
      const waiting = isAsk
        ? await PermissionAskSweep.waiting(name, file, names)
        : undefined;
      const credit = isCredit
        ? await PermissionAskSweep.credit(name, file)
        : undefined;
      const old = await PermissionAskSweep.isOld(
        file,
        PermissionAskSweep.maxAgeMs({ isToken, isCredit }),
      );

      if (old || (isAsk && waiting === undefined) || (isCredit && !credit)) {
        scan.stale.push(file);
      } else if (isToken) {
        scan.tokens.push(name);
      } else if (waiting !== undefined) {
        scan.asks.push(waiting);
      } else if (credit !== undefined) {
        scan.credits.push(credit);
      }
    }

    return scan;
  }

  /** Removes the folder's stale files and returns what is live. */
  static async sweep(
    directory: string,
    known?: string[],
  ): Promise<Pick<FolderScan, 'asks' | 'tokens'>> {
    const { asks, tokens, stale } = await PermissionAskSweep.scan(
      directory,
      known,
    );

    await Promise.all(
      stale.map(async (file) =>
        rm(file, { force: true }).catch(() => undefined),
      ),
    );

    return { asks, tokens };
  }

  /** Removes the folder if it holds nothing; a folder that is missing or not empty is left as it is. */
  static async removeIfEmpty(directory: string): Promise<void> {
    await rmdir(directory).catch(() => undefined);
  }

  /** Clears stale files and empty folders out of the other sessions' folders under `root`, up to a limit. */
  static async sweepOtherSessions(props: {
    root: string;
    keep: string;
  }): Promise<void> {
    try {
      const folders = (await readdir(props.root)).filter(
        (name) => name !== props.keep,
      );

      for (const name of folders.slice(
        0,
        PermissionAskSweep.OTHER_SESSIONS_LIMIT,
      )) {
        const directory = path.join(props.root, name);

        await PermissionAskSweep.sweep(directory);
        await PermissionAskSweep.removeIfEmpty(directory);
      }
    } catch {
      return;
    }
  }

  private static async isOld(file: string, maxAgeMs: number): Promise<boolean> {
    const modified = await stat(file).then(
      ({ mtimeMs }) => mtimeMs,
      () => undefined,
    );

    return modified !== undefined && Date.now() - modified > maxAgeMs;
  }

  private static maxAgeMs(kind: {
    isToken: boolean;
    isCredit: boolean;
  }): number {
    if (kind.isToken) {
      return PendingFileNames.ALLOWED_MAX_AGE_MS;
    }

    return kind.isCredit
      ? PendingFileNames.CREDIT_MAX_AGE_MS
      : PendingFileNames.ASK_MAX_AGE_MS;
  }

  private static async waiting(
    name: string,
    file: string,
    siblings: string[],
  ): Promise<WaitingPermission | undefined> {
    const text = await readFile(file, 'utf8').catch(() => '');
    const record = pendingPermissionRecordSchema.safeParse(text);
    if (!record.success || !PermissionAskSweep.isAlive(record.data.pid)) {
      return undefined;
    }

    const questionId = name.slice(0, -PendingFileNames.ASK_SUFFIX.length);

    return {
      questionId,
      fingerprint: record.data.fingerprint,
      agentId: record.data.agentId,
      absorbed: siblings.includes(
        `${questionId}${PendingFileNames.ABSORBED_SUFFIX}`,
      ),
    };
  }

  private static async credit(
    name: string,
    file: string,
  ): Promise<WaitingCredit | undefined> {
    const text = await readFile(file, 'utf8').catch(() => '');
    const record = pendingCreditRecordSchema.safeParse(text);

    return record.success ? { name, agentId: record.data.agentId } : undefined;
  }

  private static isAlive(pid: number): boolean {
    try {
      process.kill(pid, 0);
      return true;
    } catch (cause) {
      return (
        cause instanceof Error && 'code' in cause && cause.code === 'EPERM'
      );
    }
  }
}
