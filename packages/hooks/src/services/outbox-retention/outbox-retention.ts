import { readdir, rm, rmdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

import type { HooksConfig } from '#src/config/hooks-config.js';
import { OutboxRetentionError } from '#src/errors.js';
import { FileLock } from '#src/services/file-lock/file-lock.js';
import { RelayCursorStore } from '#src/services/relay-cursor-store/relay-cursor-store.js';

type PruneFailure = { file: string; cause: unknown };
const fsFailure = z.object({ code: z.string() });

type FolderScan = { files: string[]; folders: string[]; newest: number };
/** Seams for tests to act between the steps of a prune, as a concurrent mailbox writer would. */
type PruneHooks = { afterMailboxScan?: (folder: string) => Promise<void> };
type PruneResult = { removed: string[]; failures: PruneFailure[] };

/**
 * Deletes outbox and session files, and session mailbox and withdrawn-ask folders, nobody has written to for longer than the configured retention.
 * An outbox's relay cursor goes first, so a session resumed later, whose new outbox may reuse the old
 * file's inode, is relayed from its start. Both go under the session's own lock, the one the hooks and
 * the relay write under, and only if the outbox is still unwritten-to once the lock is held.
 */
export class OutboxRetention {
  static readonly DAY_MS = 24 * 60 * 60 * 1000;

  /**
   * A counter file and what a hook killed mid-write leaves beside it: the lock, a directory of leases
   * (or an earlier version's lock file, with the claim and pending files it left mid-takeover), and a
   * counter's temporary file. Only the age cutoff decides, so a live lock, whose directory changes
   * whenever it is taken or released, is never touched.
   */
  private static readonly SESSION_FILE =
    /\.json(\.lock(\..+\.(claimed|pending))?|\.\d+\.tmp)?$/;

  /**
   * Runs on SessionStart, which fires once per session, so the cost isn't paid on every tool call.
   * An entry that can't be deleted doesn't stop the rest; failures are thrown together at the end.
   */
  static async prune(
    config: HooksConfig,
    now: Date,
    hooks: PruneHooks = {},
  ): Promise<string[]> {
    const outbox = await OutboxRetention.pruneDirectory({
      directory: config.outboxDirectory,
      stemOf: (name) =>
        name.endsWith('.jsonl') ? name.slice(0, -'.jsonl'.length) : undefined,
      cutoffMs:
        now.getTime() - config.outboxRetentionDays * OutboxRetention.DAY_MS,
      beforeRemove: (stem) =>
        RelayCursorStore.remove(config.relayCursorsDirectory, stem),
      lockPathFor: (stem) =>
        path.join(config.sessionsDirectory, `${stem}.json.lock`),
    });
    const sessions = await OutboxRetention.pruneDirectory({
      directory: config.sessionsDirectory,
      stemOf: (name) => {
        const match = OutboxRetention.SESSION_FILE.exec(name);
        return match === null ? undefined : name.slice(0, match.index);
      },
      cutoffMs:
        now.getTime() - config.sessionRetentionDays * OutboxRetention.DAY_MS,
    });

    const mailboxes = await OutboxRetention.pruneSessionFolders({
      root: config.mailboxRoot,
      afterScan: hooks.afterMailboxScan,
      cutoffMs:
        now.getTime() - config.outboxRetentionDays * OutboxRetention.DAY_MS,
    });

    const withdrawnAsks = await OutboxRetention.pruneSessionFolders({
      root: config.withdrawnAsksDirectory,
      afterScan: undefined,
      cutoffMs:
        now.getTime() - config.outboxRetentionDays * OutboxRetention.DAY_MS,
    });

    const failures = [
      ...outbox.failures,
      ...sessions.failures,
      ...mailboxes.failures,
      ...withdrawnAsks.failures,
    ];
    if (failures.length > 0) {
      throw new OutboxRetentionError({ failures });
    }

    return [
      ...outbox.removed,
      ...sessions.removed,
      ...mailboxes.removed,
      ...withdrawnAsks.removed,
    ];
  }

  /**
   * Deletes each stale per-session folder under a root, which is the mailbox root or the
   * withdrawn-asks directory. A folder is stale when its newest entry, the folder itself, every
   * subfolder (`outbox/`, `inbox/`, ...) and every file in them, is older than the cutoff. When the
   * root has a reader lease folder `readers.d`, it is not a session folder and is skipped. A folder
   * it can't read completely is kept. Writers into these folders hold no lock, so nothing is removed
   * recursively:
   *
   * 1. Scan the folder, listing its files and subfolders and taking the newest mtime. Only a folder
   *    whose newest mtime is older than the cutoff goes on.
   * 2. Delete only the files the scan listed, one at a time, each re-statted immediately before its
   *    unlink and skipped if it is now at or past the cutoff. A file already gone is fine.
   * 3. Remove the subfolders deepest first, then the session folder, each with a non-recursive
   *    `rmdir`. ENOTEMPTY or EEXIST (a file published after the scan) or ENOENT keeps that folder
   *    and is not a failure; the session folder is then not reported removed.
   *
   * A writer that publishes after the scan therefore keeps its file. The residual edge: a writer
   * whose folder was `rmdir`'d between its `mkdir` and its `rename` gets an error, never a silent
   * loss.
   */
  private static async pruneSessionFolders(props: {
    root: string;
    cutoffMs: number;
    afterScan: ((folder: string) => Promise<void>) | undefined;
  }): Promise<PruneResult> {
    const entries = await readdir(props.root, { withFileTypes: true }).catch(
      () => [],
    );
    const result: PruneResult = { removed: [], failures: [] };

    const readers = SessionMailbox.readersDirectory(props.root);

    for (const entry of entries.filter(
      (candidate) =>
        candidate.isDirectory() &&
        path.join(props.root, candidate.name) !== readers,
    )) {
      const folder = path.join(props.root, entry.name);
      try {
        const scan = await OutboxRetention.scanFolder(folder);
        await props.afterScan?.(folder);
        if (
          scan.newest < props.cutoffMs &&
          (await OutboxRetention.removeScanned(scan, props.cutoffMs))
        ) {
          result.removed.push(folder);
        }
      } catch (cause) {
        result.failures.push({ file: folder, cause });
      }
    }

    return result;
  }

  /**
   * Lists a folder's files and, deepest first, its folders, with the newest mtime among them. An entry
   * that vanishes or can't be read mid-walk counts as touched, so a folder racing with its writer is kept.
   */
  private static async scanFolder(folder: string): Promise<FolderScan> {
    const scan: FolderScan = {
      files: [],
      folders: [],
      newest: Number.NEGATIVE_INFINITY,
    };
    try {
      await OutboxRetention.walk(folder, scan);
    } catch {
      scan.newest = Number.POSITIVE_INFINITY;
    }
    return scan;
  }

  private static async walk(folder: string, scan: FolderScan): Promise<void> {
    scan.newest = Math.max(scan.newest, (await stat(folder)).mtimeMs);
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const child = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        await OutboxRetention.walk(child, scan);
      } else {
        scan.newest = Math.max(scan.newest, (await stat(child)).mtimeMs);
        scan.files.push(child);
      }
    }
    scan.folders.push(folder);
  }

  /** Steps 2 and 3 of the mailbox protocol. Answers whether the session folder itself was removed. */
  private static async removeScanned(
    scan: FolderScan,
    cutoffMs: number,
  ): Promise<boolean> {
    for (const file of scan.files) {
      let modified = Number.POSITIVE_INFINITY;
      await OutboxRetention.tolerate(async () => {
        modified = (await stat(file)).mtimeMs;
      }, ['ENOENT']);
      if (modified < cutoffMs) {
        await OutboxRetention.tolerate(() => unlink(file), ['ENOENT']);
      }
    }

    let removedAll = true;
    for (const folder of scan.folders) {
      const removed = await OutboxRetention.tolerate(
        () => rmdir(folder),
        ['ENOTEMPTY', 'EEXIST', 'ENOENT'],
      );
      removedAll &&= removed;
    }
    return removedAll;
  }

  /** Runs a filesystem step; answers false when it failed with one of the expected codes, and rethrows any other failure. */
  private static async tolerate(
    work: () => Promise<void>,
    codes: string[],
  ): Promise<boolean> {
    try {
      await work();
      return true;
    } catch (error) {
      const failure = fsFailure.safeParse(error);
      if (failure.success && codes.includes(failure.data.code)) {
        return false;
      }
      throw error;
    }
  }

  private static async pruneDirectory(props: {
    directory: string;
    stemOf: (name: string) => string | undefined;
    cutoffMs: number;
    beforeRemove?: (stem: string) => Promise<void>;
    lockPathFor?: (stem: string) => string;
  }): Promise<PruneResult> {
    const { directory, stemOf, cutoffMs, beforeRemove, lockPathFor } = props;
    const names = await readdir(directory).catch(() => []);
    const result: PruneResult = { removed: [], failures: [] };

    for (const name of names) {
      const stem = stemOf(name);
      if (stem === undefined) {
        continue;
      }
      const file = path.join(directory, name);
      const isExpired = async (): Promise<boolean> => {
        const modified = await stat(file).then(
          (stats) => stats.mtimeMs,
          () => Number.POSITIVE_INFINITY,
        );
        return modified < cutoffMs;
      };

      if (await isExpired()) {
        try {
          const remove = async (): Promise<boolean> => {
            if (!(await isExpired())) {
              return false;
            }
            await beforeRemove?.(stem);
            await rm(file, { force: true, recursive: file.endsWith('.lock') });
            return true;
          };

          const removed =
            lockPathFor === undefined
              ? await remove()
              : await new FileLock({ lockPath: lockPathFor(stem) }).hold(
                  remove,
                );
          if (removed) {
            result.removed.push(file);
          }
        } catch (cause) {
          result.failures.push({ file, cause });
        }
      }
    }

    return result;
  }
}
